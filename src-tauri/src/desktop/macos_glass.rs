use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(i32)]
pub enum AppearanceMode {
    System = 0,
    Light = 1,
    Dark = 2,
}

impl AppearanceMode {
    pub fn parse(mode: &str) -> Result<Self, String> {
        match mode.trim().to_ascii_lowercase().as_str() {
            "system" | "auto" => Ok(Self::System),
            "light" => Ok(Self::Light),
            "dark" => Ok(Self::Dark),
            other => Err(format!("Unsupported appearance mode: {other}")),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlassStatus {
    pub supported: bool,
    pub active: bool,
    pub platform: String,
    pub os_major: i32,
}

pub fn platform_name() -> &'static str {
    #[cfg(target_os = "macos")]
    {
        "macos"
    }
    #[cfg(target_os = "windows")]
    {
        "windows"
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        std::env::consts::OS
    }
}

pub fn status() -> GlassStatus {
    GlassStatus {
        supported: is_supported(),
        active: is_active(),
        platform: platform_name().to_string(),
        os_major: os_major_version(),
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use super::AppearanceMode;
    use std::ffi::{c_int, c_void};
    use std::sync::atomic::{AtomicBool, Ordering};

    static GLASS_ACTIVE: AtomicBool = AtomicBool::new(false);

    extern "C" {
        fn nm_macos_major_version() -> c_int;
        fn nm_macos_is_glass_supported() -> bool;
        fn nm_macos_attach_glass(ns_window_ptr: *mut c_void, wk_webview_ptr: *mut c_void) -> bool;
        fn nm_macos_set_appearance(ns_window_ptr: *mut c_void, mode: c_int);
    }

    pub fn os_major_version() -> i32 {
        unsafe { nm_macos_major_version() }
    }

    pub fn is_supported() -> bool {
        unsafe { nm_macos_is_glass_supported() }
    }

    pub fn is_active() -> bool {
        GLASS_ACTIVE.load(Ordering::SeqCst)
    }

    pub fn attach_glass(window: &tauri::WebviewWindow) {
        if !is_supported() {
            GLASS_ACTIVE.store(false, Ordering::SeqCst);
            return;
        }
        let win = window.clone();
        if let Err(err) = window.with_webview(move |webview| {
            let ns_window_ptr = match win.ns_window() {
                Ok(ptr) => ptr.cast::<c_void>(),
                Err(err) => {
                    eprintln!("[macos-glass] Failed to read NSWindow pointer: {err}");
                    GLASS_ACTIVE.store(false, Ordering::SeqCst);
                    return;
                }
            };
            let wk_ptr = webview.inner().cast::<c_void>();
            let attached = unsafe { nm_macos_attach_glass(ns_window_ptr, wk_ptr) };
            GLASS_ACTIVE.store(attached, Ordering::SeqCst);
        }) {
            eprintln!("[macos-glass] Failed to access WKWebView handle: {err}");
            GLASS_ACTIVE.store(false, Ordering::SeqCst);
        }
    }

    pub fn set_appearance(window: &tauri::WebviewWindow, mode: AppearanceMode) -> Result<(), String> {
        let win = window.clone();
        let mode_code = mode as c_int;
        window
            .run_on_main_thread(move || {
                if let Ok(ns_window_ptr) = win.ns_window() {
                    unsafe {
                        nm_macos_set_appearance(ns_window_ptr.cast::<c_void>(), mode_code);
                    }
                }
            })
            .map_err(|e| e.to_string())
    }
}

#[cfg(not(target_os = "macos"))]
mod imp {
    use super::AppearanceMode;

    pub fn os_major_version() -> i32 {
        0
    }

    pub fn is_supported() -> bool {
        false
    }

    pub fn is_active() -> bool {
        false
    }

    #[allow(dead_code)]
    pub fn attach_glass(_window: &tauri::WebviewWindow) {}

    pub fn set_appearance(
        _window: &tauri::WebviewWindow,
        _mode: AppearanceMode,
    ) -> Result<(), String> {
        Ok(())
    }
}

pub use imp::{attach_glass, is_active, is_supported, os_major_version, set_appearance};
