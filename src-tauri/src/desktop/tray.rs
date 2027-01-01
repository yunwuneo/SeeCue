use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WebviewWindow};

use crate::desktop::hotkey::HOTKEY_LABEL;

pub const TRAY_ID: &str = "seecue-tray";

pub const MENU_SUMMON: &str = "pet_summon";
pub const MENU_TOGGLE_VISIBLE: &str = "pet_toggle_visible";
pub const MENU_OPEN_MAIN: &str = "pet_open_main";
pub const MENU_QUIT: &str = "pet_quit";

fn summon_label(hotkey_registered: bool) -> String {
    if hotkey_registered {
        format!("截屏召唤 ({HOTKEY_LABEL})")
    } else {
        "截屏召唤".to_string()
    }
}

fn toggle_visible_label(pet_visible: bool) -> &'static str {
    if pet_visible {
        "隐藏桌宠"
    } else {
        "显示桌宠"
    }
}

pub fn build_tray_menu(
    app: &AppHandle,
    hotkey_registered: bool,
    pet_visible: bool,
    sidecar_ready: bool,
) -> Result<Menu<tauri::Wry>, String> {
    let summon_text = summon_label(hotkey_registered);
    let summon_item = MenuItem::with_id(app, MENU_SUMMON, summon_text, sidecar_ready, None::<&str>)
        .map_err(|e| e.to_string())?;
    let toggle_item = MenuItem::with_id(
        app,
        MENU_TOGGLE_VISIBLE,
        toggle_visible_label(pet_visible),
        true,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    let sep1 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let open_main_item = MenuItem::with_id(
        app,
        MENU_OPEN_MAIN,
        "打开 SeeCue 主窗口",
        true,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    let sep2 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let quit_item = MenuItem::with_id(app, MENU_QUIT, "退出 SeeCue", true, None::<&str>)
        .map_err(|e| e.to_string())?;

    Menu::with_items(
        app,
        &[
            &summon_item,
            &toggle_item,
            &sep1,
            &open_main_item,
            &sep2,
            &quit_item,
        ],
    )
    .map_err(|e| e.to_string())
}

pub fn handle_menu_event(app: &AppHandle, id: &str) {
    match id {
        MENU_SUMMON => {
            let handle = app.clone();
            std::thread::spawn(move || {
                crate::desktop::pet::trigger_summon_from_tray(&handle);
            });
        }
        MENU_TOGGLE_VISIBLE => {
            let handle = app.clone();
            std::thread::spawn(move || {
                crate::desktop::pet::toggle_orb_visibility_from_menu(&handle);
            });
        }
        MENU_OPEN_MAIN => {
            crate::desktop::pet::open_main_window_internal(app, None);
        }
        MENU_QUIT => {
            crate::desktop::request_ordered_exit(app);
        }
        _ => {}
    }
}

pub fn setup_tray(
    app: &AppHandle,
    hotkey_registered: bool,
    pet_visible: bool,
) -> Result<(), String> {
    let icon = Image::from_bytes(include_bytes!("../../icons/32x32.png"))
        .map_err(|e| format!("加载托盘图标失败：{e}"))?;
    let sidecar_ready = app
        .state::<crate::desktop::sidecar::SidecarState>()
        .bound_port()
        .is_some();
    let menu = build_tray_menu(app, hotkey_registered, pet_visible, sidecar_ready)?;

    TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon)
        .tooltip("SeeCue")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                crate::desktop::pet::open_main_window_internal(app, None);
            }
        })
        .build(app)
        .map_err(|e| format!("创建系统托盘失败：{e}"))?;

    Ok(())
}

pub fn update_tray_menu(
    app: &AppHandle,
    hotkey_registered: bool,
    pet_visible: bool,
    sidecar_ready: bool,
) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Ok(menu) = build_tray_menu(app, hotkey_registered, pet_visible, sidecar_ready) {
            let _ = tray.set_menu(Some(menu));
        }
    }
}

pub fn remove_tray(app: &AppHandle) {
    let _ = app.remove_tray_by_id(TRAY_ID);
}

pub fn show_orb_context_menu(
    app: &AppHandle,
    window: &WebviewWindow,
    hotkey_registered: bool,
    pet_visible: bool,
    sidecar_ready: bool,
) -> Result<(), String> {
    let menu = build_tray_menu(app, hotkey_registered, pet_visible, sidecar_ready)?;
    window.popup_menu(&menu).map_err(|e| e.to_string())
}
