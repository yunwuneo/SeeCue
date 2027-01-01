use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::AppHandle;

pub const ORB_LOGICAL_W: f64 = 84.0;
pub const ORB_LOGICAL_H: f64 = 88.0;
pub const PANEL_LOGICAL_W: f64 = 420.0;
pub const PANEL_SHADOW_PAD: f64 = 12.0;
pub const PANEL_DEFAULT_CONTENT_H: f64 = 320.0;
pub const PANEL_MIN_CONTENT_H: f64 = 120.0;
pub const PANEL_MAX_CONTENT_H: f64 = 760.0;
pub const CONSENT_LOGICAL_W: f64 = 480.0;
pub const CONSENT_LOGICAL_H: f64 = 560.0;

pub const EDGE_INSET_LOGICAL: f64 = 12.0;
pub const SNAP_THRESHOLD_LOGICAL: f64 = 20.0;
pub const GAP_LOGICAL: f64 = 8.0;
pub const DEFAULT_BOTTOM_RIGHT_MARGIN_LOGICAL: f64 = 16.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PhysicalRect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl PhysicalRect {
    pub fn width(self) -> i32 {
        (self.right - self.left).max(0)
    }

    pub fn height(self) -> i32 {
        (self.bottom - self.top).max(0)
    }

    pub fn center_x(self) -> i32 {
        self.left + self.width() / 2
    }

    pub fn center_y(self) -> i32 {
        self.top + self.height() / 2
    }

    pub fn contains_point(self, x: i32, y: i32) -> bool {
        x >= self.left && x < self.right && y >= self.top && y < self.bottom
    }

    pub fn contains_rect(self, inner: PhysicalRect) -> bool {
        inner.left >= self.left
            && inner.top >= self.top
            && inner.right <= self.right
            && inner.bottom <= self.bottom
    }

    pub fn intersects(self, other: PhysicalRect) -> bool {
        self.left < other.right
            && self.right > other.left
            && self.top < other.bottom
            && self.bottom > other.top
    }

    pub fn inset(self, pad: i32) -> PhysicalRect {
        let l = self.left + pad;
        let t = self.top + pad;
        let r = (self.right - pad).max(l);
        let b = (self.bottom - pad).max(t);
        PhysicalRect {
            left: l,
            top: t,
            right: r,
            bottom: b,
        }
    }

    pub fn clamp_into(self, bounds: PhysicalRect) -> PhysicalRect {
        let w = self.width();
        let h = self.height();
        let max_left = (bounds.right - w).max(bounds.left);
        let max_top = (bounds.bottom - h).max(bounds.top);
        let left = self.left.clamp(bounds.left, max_left);
        let top = self.top.clamp(bounds.top, max_top);
        PhysicalRect {
            left,
            top,
            right: left + w,
            bottom: top + h,
        }
    }
}

#[derive(Debug, Clone)]
pub struct MonitorDetails {
    pub device_name: String,
    pub rc_monitor: PhysicalRect,
    pub rc_work: PhysicalRect,
    pub scale: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedPetState {
    pub visible: bool,
    pub monitor_name: Option<String>,
    pub relative_x: Option<f64>,
    pub relative_y: Option<f64>,
}

impl Default for PersistedPetState {
    fn default() -> Self {
        Self {
            visible: true,
            monitor_name: None,
            relative_x: None,
            relative_y: None,
        }
    }
}

pub fn pet_state_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = crate::desktop::sidecar::ensure_app_data_dir(app).map_err(|e| e.to_string())?;
    Ok(dir.join("desktop-pet-state.json"))
}

pub fn load_persisted_pet_state(app: &AppHandle) -> PersistedPetState {
    let Ok(path) = pet_state_file_path(app) else {
        return PersistedPetState::default();
    };
    let Ok(raw) = std::fs::read_to_string(path) else {
        return PersistedPetState::default();
    };
    serde_json::from_str::<PersistedPetState>(&raw).unwrap_or_default()
}

pub fn save_persisted_pet_state(app: &AppHandle, state: &PersistedPetState) -> Result<(), String> {
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::{Mutex, OnceLock};

    static STATE_SAVE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

    let _guard = STATE_SAVE_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(|p| p.into_inner());
    let path = pet_state_file_path(app)?;
    let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let tmp = path.with_extension(format!("json.{pid}.{seq}.tmp"));
    let json = serde_json::to_string_pretty(state).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, json).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        e.to_string()
    })?;
    if std::fs::rename(&tmp, &path).is_err() {
        let _ = std::fs::remove_file(&path);
        if let Err(err) = std::fs::rename(&tmp, &path) {
            let _ = std::fs::remove_file(&tmp);
            return Err(err.to_string());
        }
    }
    Ok(())
}

pub fn pet_init_script(window_role: &str, transparent: bool) -> String {
    let transparent_flag = if transparent { "true" } else { "false" };
    format!(
        r#"(function(){{
  window.__NEWMEET_NATIVE_SHELL__ = {{ platform: "windows", nativeGlass: "none", osMajor: 0 }};
  window.__NEWMEET_PET_WINDOW__ = "{window_role}";
  var ensureTransparentStyle = function() {{
    if (!{transparent_flag}) return;
    if (document.getElementById("nm-pet-transparent")) return;
    var root = document.head || document.documentElement;
    if (!root) return;
    var style = document.createElement("style");
    style.id = "nm-pet-transparent";
    style.textContent = "html,body{{background:transparent!important;background-color:transparent!important;overflow:hidden!important;}}";
    root.appendChild(style);
  }};
  var apply = function() {{
    var el = document.documentElement;
    if (!el) return;
    el.dataset.platform = "windows";
    el.dataset.nativeGlass = "none";
    el.dataset.petWindow = "{window_role}";
    if ({transparent_flag}) {{
      el.dataset.transparentWindow = "true";
      ensureTransparentStyle();
    }}
  }};
  if (document.documentElement) {{
    apply();
    if ({transparent_flag}) {{
      document.addEventListener("DOMContentLoaded", ensureTransparentStyle, {{ once: true }});
    }}
  }} else {{
    document.addEventListener("DOMContentLoaded", apply, {{ once: true }});
  }}
}})();"#
    )
}

pub fn compute_orb_rect(state: &PersistedPetState, mon: &MonitorDetails) -> PhysicalRect {
    let scale = mon.scale.max(0.5);
    let w = (ORB_LOGICAL_W * scale).round() as i32;
    let h = (ORB_LOGICAL_H * scale).round() as i32;
    let inset = (EDGE_INSET_LOGICAL * scale).round() as i32;
    let work = mon.rc_work;
    let safe = work.inset(inset);

    let (left, top) = match (state.relative_x, state.relative_y) {
        (Some(rx), Some(ry)) if rx.is_finite() && ry.is_finite() => {
            let avail_w = (safe.width() - w).max(0) as f64;
            let avail_h = (safe.height() - h).max(0) as f64;
            let x = safe.left + (rx.clamp(0.0, 1.0) * avail_w).round() as i32;
            let y = safe.top + (ry.clamp(0.0, 1.0) * avail_h).round() as i32;
            (x, y)
        }
        _ => {
            let margin = (DEFAULT_BOTTOM_RIGHT_MARGIN_LOGICAL * scale).round() as i32;
            (work.right - w - margin, work.bottom - h - margin)
        }
    };

    PhysicalRect {
        left,
        top,
        right: left + w,
        bottom: top + h,
    }
    .clamp_into(safe)
}

pub fn compute_orb_relative_pos(rect: PhysicalRect, mon: &MonitorDetails) -> (f64, f64) {
    let scale = mon.scale.max(0.5);
    let inset = (EDGE_INSET_LOGICAL * scale).round() as i32;
    let safe = mon.rc_work.inset(inset);
    let avail_w = (safe.width() - rect.width()).max(0) as f64;
    let avail_h = (safe.height() - rect.height()).max(0) as f64;
    let rx = if avail_w > 0.0 {
        ((rect.left - safe.left) as f64 / avail_w).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let ry = if avail_h > 0.0 {
        ((rect.top - safe.top) as f64 / avail_h).clamp(0.0, 1.0)
    } else {
        0.0
    };
    (rx, ry)
}

pub fn snap_orb_rect(rect: PhysicalRect, mon: &MonitorDetails) -> PhysicalRect {
    let scale = mon.scale.max(0.5);
    let inset = (EDGE_INSET_LOGICAL * scale).round() as i32;
    let snap = (SNAP_THRESHOLD_LOGICAL * scale).round() as i32;
    let safe = mon.rc_work.inset(inset);
    let mut r = rect.clamp_into(safe);
    let w = r.width();
    let h = r.height();

    if (r.left - safe.left).abs() <= snap {
        r.left = safe.left;
        r.right = r.left + w;
    } else if (safe.right - r.right).abs() <= snap {
        r.right = safe.right;
        r.left = r.right - w;
    }

    if (r.top - safe.top).abs() <= snap {
        r.top = safe.top;
        r.bottom = r.top + h;
    } else if (safe.bottom - r.bottom).abs() <= snap {
        r.bottom = safe.bottom;
        r.top = r.bottom - h;
    }

    r
}

pub fn compute_panel_rect(
    orb_rect: PhysicalRect,
    mon: &MonitorDetails,
    content_logical_h: f64,
) -> PhysicalRect {
    let scale = mon.scale.max(0.5);
    let clamped_content = content_logical_h.clamp(PANEL_MIN_CONTENT_H, PANEL_MAX_CONTENT_H);
    let panel_w = (PANEL_LOGICAL_W * scale).round() as i32;
    let panel_h = ((clamped_content + PANEL_SHADOW_PAD * 2.0) * scale).round() as i32;
    let inset = (EDGE_INSET_LOGICAL * scale).round() as i32;
    let gap = (GAP_LOGICAL * scale).round() as i32;
    let safe = mon.rc_work.inset(inset);

    let prefer_right = orb_rect.center_x() < safe.center_x();
    let prefer_above = orb_rect.center_y() > safe.center_y();

    let x_right = orb_rect.right + gap;
    let x_left = orb_rect.left - gap - panel_w;
    let y_above = orb_rect.bottom - panel_h;
    let y_below = orb_rect.top;

    let xs = if prefer_right {
        [x_right, x_left]
    } else {
        [x_left, x_right]
    };
    let ys = if prefer_above {
        [y_above, y_below]
    } else {
        [y_below, y_above]
    };

    let candidates = [
        PhysicalRect {
            left: xs[0],
            top: ys[0],
            right: xs[0] + panel_w,
            bottom: ys[0] + panel_h,
        },
        PhysicalRect {
            left: xs[0],
            top: ys[1],
            right: xs[0] + panel_w,
            bottom: ys[1] + panel_h,
        },
        PhysicalRect {
            left: xs[1],
            top: ys[0],
            right: xs[1] + panel_w,
            bottom: ys[0] + panel_h,
        },
        PhysicalRect {
            left: xs[1],
            top: ys[1],
            right: xs[1] + panel_w,
            bottom: ys[1] + panel_h,
        },
    ];

    for c in candidates {
        if safe.contains_rect(c) {
            return c;
        }
    }
    candidates[0].clamp_into(safe)
}

pub fn compute_centered_rect(
    mon: &MonitorDetails,
    logical_w: f64,
    logical_h: f64,
) -> PhysicalRect {
    let scale = mon.scale.max(0.5);
    let w = (logical_w * scale).round() as i32;
    let h = (logical_h * scale).round() as i32;
    let left = mon.rc_work.left + (mon.rc_work.width() - w) / 2;
    let top = mon.rc_work.top + (mon.rc_work.height() - h) / 2;
    PhysicalRect {
        left,
        top,
        right: left + w,
        bottom: top + h,
    }
    .clamp_into(mon.rc_work)
}

#[cfg(target_os = "windows")]
mod imp {
    use super::*;
    use std::collections::HashMap;
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex, OnceLock};
    use windows_sys::Win32::Foundation::{
        CloseHandle, GetLastError, BOOL, ERROR_ALREADY_EXISTS, HANDLE, HWND, LPARAM, LRESULT,
        POINT, RECT, WPARAM,
    };
    use windows_sys::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, MonitorFromPoint, MonitorFromWindow, HDC, HMONITOR,
        MONITORINFOEXW, MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTOPRIMARY,
    };
    use windows_sys::Win32::System::Threading::{CreateMutexW, GetCurrentThreadId};
    use windows_sys::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, EnumChildWindows, GetClientRect, GetCursorPos, GetForegroundWindow,
        GetMessageW, GetParent, GetWindowLongPtrW, GetWindowRect, GetWindowThreadProcessId,
        PeekMessageW, PostMessageW, PostThreadMessageW, RegisterWindowMessageW,
        SetForegroundWindow, SetWindowDisplayAffinity, SetWindowLongPtrW, SetWindowPos,
        SetWindowsHookExW, ShowWindow, UnhookWindowsHookEx, GWL_EXSTYLE, HHOOK, HWND_BROADCAST,
        HWND_TOPMOST, MA_NOACTIVATE, MSG, MSLLHOOKSTRUCT, PM_NOREMOVE, SPI_SETWORKAREA,
        SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SWP_SHOWWINDOW,
        SW_HIDE, SW_SHOWNOACTIVATE, WDA_EXCLUDEFROMCAPTURE, WDA_NONE, WH_MOUSE_LL,
        WM_DISPLAYCHANGE, WM_DPICHANGED, WM_LBUTTONDOWN, WM_MBUTTONDOWN, WM_MOUSEACTIVATE,
        WM_NCDESTROY, WM_NCLBUTTONDOWN, WM_NCRBUTTONDOWN, WM_QUIT, WM_RBUTTONDOWN,
        WM_SETTINGCHANGE, WM_USER, WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
        WS_EX_TOPMOST,
    };

    const PET_SUBCLASS_ID: usize = 0x5EED_0001;
    const MAIN_SUBCLASS_ID: usize = 0x5EED_0002;

    static ALLOW_FOCUS_MAP: OnceLock<Mutex<HashMap<isize, bool>>> = OnceLock::new();
    static PREV_FOREGROUND_HWND: OnceLock<Mutex<isize>> = OnceLock::new();
    static DISPLAY_CHANGE_CB: OnceLock<Mutex<Option<Arc<dyn Fn() + Send + Sync>>>> = OnceLock::new();
    static DISPLAY_CHANGE_PENDING: AtomicBool = AtomicBool::new(false);
    static WAKE_MAIN_CB: OnceLock<Mutex<Option<Arc<dyn Fn() + Send + Sync>>>> = OnceLock::new();
    static WAKE_MSG_ID: OnceLock<u32> = OnceLock::new();

    struct OutsideHookState {
        enabled: bool,
        thread_id: u32,
        join: Option<std::thread::JoinHandle<()>>,
        rects: Arc<Mutex<Vec<PhysicalRect>>>,
        callback: Arc<Mutex<Option<Arc<dyn Fn() + Send + Sync>>>>,
    }

    static OUTSIDE_HOOK: OnceLock<Mutex<OutsideHookState>> = OnceLock::new();
    static ACTIVE_HOOK_CONTEXT: OnceLock<
        Mutex<Option<(Arc<Mutex<Vec<PhysicalRect>>>, Arc<Mutex<Option<Arc<dyn Fn() + Send + Sync>>>>)>>,
    > = OnceLock::new();

    fn to_wide_null(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    fn allow_focus_map() -> &'static Mutex<HashMap<isize, bool>> {
        ALLOW_FOCUS_MAP.get_or_init(|| Mutex::new(HashMap::new()))
    }

    fn prev_foreground() -> &'static Mutex<isize> {
        PREV_FOREGROUND_HWND.get_or_init(|| Mutex::new(0))
    }

    fn wake_msg_id() -> u32 {
        *WAKE_MSG_ID.get_or_init(|| unsafe {
            let name = to_wide_null("SeeCue_ActivateExisting_v1");
            RegisterWindowMessageW(name.as_ptr())
        })
    }

    pub struct SingleInstanceGuard {
        handle: Mutex<isize>,
    }

    impl SingleInstanceGuard {
        pub fn release(&self) {
            let raw = {
                let mut guard = self.handle.lock().unwrap_or_else(|p| p.into_inner());
                let val = *guard;
                *guard = 0;
                val
            };
            if raw != 0 {
                unsafe {
                    CloseHandle(raw as HANDLE);
                }
            }
        }
    }

    impl Drop for SingleInstanceGuard {
        fn drop(&mut self) {
            self.release();
        }
    }

    pub fn acquire_single_instance_or_wake() -> Option<SingleInstanceGuard> {
        unsafe {
            let name = to_wide_null("Local\\SeeCue.Desktop.SingleInstance.v1");
            let handle = CreateMutexW(std::ptr::null(), 0, name.as_ptr());
            if handle.is_null() {
                return None;
            }
            if GetLastError() == ERROR_ALREADY_EXISTS {
                let msg = wake_msg_id();
                if msg != 0 {
                    let _ = PostMessageW(HWND_BROADCAST, msg, 0, 0);
                }
                CloseHandle(handle);
                return None;
            }
            Some(SingleInstanceGuard {
                handle: Mutex::new(handle as isize),
            })
        }
    }

    pub fn set_display_change_callback(cb: Arc<dyn Fn() + Send + Sync>) {
        let cell = DISPLAY_CHANGE_CB.get_or_init(|| Mutex::new(None));
        *cell.lock().unwrap_or_else(|p| p.into_inner()) = Some(cb);
    }

    pub fn set_wake_main_callback(cb: Arc<dyn Fn() + Send + Sync>) {
        let cell = WAKE_MAIN_CB.get_or_init(|| Mutex::new(None));
        *cell.lock().unwrap_or_else(|p| p.into_inner()) = Some(cb);
    }

    unsafe extern "system" fn pet_subclass_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        uid_subclass: usize,
        ref_data: usize,
    ) -> LRESULT {
        match msg {
            WM_MOUSEACTIVATE => {
                let key = hwnd as isize;
                let allow = allow_focus_map()
                    .lock()
                    .ok()
                    .and_then(|m| m.get(&key).copied())
                    .unwrap_or(false);
                if !allow {
                    return MA_NOACTIVATE as LRESULT;
                }
            }
            WM_DISPLAYCHANGE | WM_DPICHANGED | WM_SETTINGCHANGE => {
                if ref_data == 1 {
                    let relevant = msg != WM_SETTINGCHANGE || wparam == SPI_SETWORKAREA as usize;
                    if relevant && !DISPLAY_CHANGE_PENDING.swap(true, Ordering::AcqRel) {
                        let cb_opt = DISPLAY_CHANGE_CB
                            .get()
                            .and_then(|cell| cell.lock().ok().and_then(|g| g.clone()));
                        if let Some(cb) = cb_opt {
                            std::thread::spawn(move || {
                                std::thread::sleep(std::time::Duration::from_millis(120));
                                DISPLAY_CHANGE_PENDING.store(false, Ordering::Release);
                                cb();
                            });
                        } else {
                            DISPLAY_CHANGE_PENDING.store(false, Ordering::Release);
                        }
                    }
                }
            }
            WM_NCDESTROY => {
                let key = hwnd as isize;
                if let Some(map) = ALLOW_FOCUS_MAP.get() {
                    if let Ok(mut guard) = map.lock() {
                        guard.remove(&key);
                    }
                }
                let _ = RemoveWindowSubclass(hwnd, Some(pet_subclass_proc), uid_subclass);
            }
            _ => {}
        }
        DefSubclassProc(hwnd, msg, wparam, lparam)
    }

    unsafe extern "system" fn main_subclass_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        uid_subclass: usize,
        _ref_data: usize,
    ) -> LRESULT {
        if msg == WM_NCDESTROY {
            let _ = RemoveWindowSubclass(hwnd, Some(main_subclass_proc), uid_subclass);
            return DefSubclassProc(hwnd, msg, wparam, lparam);
        }
        if msg == wake_msg_id() && msg != 0 {
            if let Some(cell) = WAKE_MAIN_CB.get() {
                if let Some(cb) = cell.lock().ok().and_then(|g| g.clone()) {
                    std::thread::spawn(move || cb());
                }
            }
            return 0;
        }
        DefSubclassProc(hwnd, msg, wparam, lparam)
    }

    pub fn is_window_on_current_thread(hwnd: isize) -> bool {
        if hwnd == 0 {
            return true;
        }
        unsafe {
            let mut pid = 0u32;
            let owner_tid = GetWindowThreadProcessId(hwnd as HWND, &mut pid);
            owner_tid == 0 || owner_tid == GetCurrentThreadId()
        }
    }

    pub fn install_main_wake_subclass(hwnd: isize) {
        let _ = wake_msg_id();
        unsafe {
            let ok = SetWindowSubclass(hwnd as HWND, Some(main_subclass_proc), MAIN_SUBCLASS_ID, 0);
            if ok == 0 {
                eprintln!("[seecue-win32] SetWindowSubclass failed for main window {hwnd:#x}");
            }
        }
    }

    pub fn apply_non_activating_tool_window(hwnd: isize, listen_display_change: bool) {
        let h = hwnd as HWND;
        {
            let mut map = allow_focus_map().lock().unwrap_or_else(|p| p.into_inner());
            map.insert(hwnd, false);
        }
        let ref_data = if listen_display_change { 1 } else { 0 };
        unsafe {
            let ex_style = GetWindowLongPtrW(h, GWL_EXSTYLE);
            let next_style = (ex_style
                | WS_EX_TOOLWINDOW as isize
                | WS_EX_NOACTIVATE as isize
                | WS_EX_TOPMOST as isize)
                & !(WS_EX_APPWINDOW as isize);
            SetWindowLongPtrW(h, GWL_EXSTYLE, next_style);
            let ok = SetWindowSubclass(h, Some(pet_subclass_proc), PET_SUBCLASS_ID, ref_data);
            if ok == 0 {
                eprintln!("[seecue-win32] SetWindowSubclass failed for pet window {hwnd:#x}");
            }
            SetWindowPos(
                h,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
    }

    pub fn set_window_allow_focus(hwnd: isize, allow: bool, own_hwnds: &[isize]) {
        let h = hwnd as HWND;
        {
            let mut map = allow_focus_map().lock().unwrap_or_else(|p| p.into_inner());
            map.insert(hwnd, allow);
        }
        unsafe {
            let ex_style = GetWindowLongPtrW(h, GWL_EXSTYLE);
            if allow {
                let fg = GetForegroundWindow() as isize;
                if fg != 0 && !own_hwnds.contains(&fg) {
                    *prev_foreground().lock().unwrap_or_else(|p| p.into_inner()) = fg;
                }
                let next_style = ex_style & !(WS_EX_NOACTIVATE as isize);
                SetWindowLongPtrW(h, GWL_EXSTYLE, next_style);
                SetWindowPos(
                    h,
                    HWND_TOPMOST,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED,
                );
                SetForegroundWindow(h);
            } else {
                let next_style = ex_style | WS_EX_NOACTIVATE as isize;
                SetWindowLongPtrW(h, GWL_EXSTYLE, next_style);
                SetWindowPos(
                    h,
                    HWND_TOPMOST,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
                let fg = GetForegroundWindow() as isize;
                if fg == hwnd {
                    let prev = {
                        let mut p = prev_foreground().lock().unwrap_or_else(|p| p.into_inner());
                        let v = *p;
                        *p = 0;
                        v
                    };
                    if prev != 0 {
                        let _ = SetForegroundWindow(prev as HWND);
                    }
                }
            }
        }
    }

    pub fn show_window_no_activate(hwnd: isize, rect: PhysicalRect) {
        unsafe {
            SetWindowPos(
                hwnd as HWND,
                HWND_TOPMOST,
                rect.left,
                rect.top,
                rect.width(),
                rect.height(),
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
        }
    }

    pub fn move_resize_window_no_activate(hwnd: isize, rect: PhysicalRect) {
        unsafe {
            SetWindowPos(
                hwnd as HWND,
                HWND_TOPMOST,
                rect.left,
                rect.top,
                rect.width(),
                rect.height(),
                SWP_NOACTIVATE,
            );
        }
    }

    pub fn hide_window_native(hwnd: isize) {
        unsafe {
            ShowWindow(hwnd as HWND, SW_HIDE);
        }
    }

    pub fn show_window_no_activate_only(hwnd: isize) {
        unsafe {
            ShowWindow(hwnd as HWND, SW_SHOWNOACTIVATE);
        }
    }

    pub fn get_client_size(hwnd: isize) -> Option<(i32, i32)> {
        if hwnd == 0 {
            return None;
        }
        unsafe {
            let mut rc: RECT = std::mem::zeroed();
            if GetClientRect(hwnd as HWND, &mut rc) != 0 {
                Some(((rc.right - rc.left).max(0), (rc.bottom - rc.top).max(0)))
            } else {
                None
            }
        }
    }

    struct DirectChildSyncCtx {
        parent: HWND,
        width: i32,
        height: i32,
        flags: u32,
    }

    unsafe extern "system" fn sync_direct_child_proc(child: HWND, lparam: LPARAM) -> BOOL {
        let ctx = &*(lparam as *const DirectChildSyncCtx);
        if GetParent(child) == ctx.parent {
            SetWindowPos(
                child,
                std::ptr::null_mut(),
                0,
                0,
                ctx.width,
                ctx.height,
                ctx.flags,
            );
        }
        1
    }

    pub fn sync_child_windows_no_activate(
        parent_hwnd: isize,
        width: i32,
        height: i32,
        show: bool,
    ) {
        if parent_hwnd == 0 || width <= 0 || height <= 0 {
            return;
        }
        let mut flags = SWP_NOZORDER | SWP_NOACTIVATE;
        if show {
            flags |= SWP_SHOWWINDOW;
        }
        let ctx = DirectChildSyncCtx {
            parent: parent_hwnd as HWND,
            width,
            height,
            flags,
        };
        unsafe {
            EnumChildWindows(
                ctx.parent,
                Some(sync_direct_child_proc),
                &ctx as *const _ as LPARAM,
            );
        }
    }

    pub fn set_exclude_from_capture(hwnd: isize, exclude: bool) -> bool {
        unsafe {
            let affinity = if exclude {
                WDA_EXCLUDEFROMCAPTURE
            } else {
                WDA_NONE
            };
            SetWindowDisplayAffinity(hwnd as HWND, affinity) != 0
        }
    }

    pub fn get_cursor_pos() -> Option<(i32, i32)> {
        unsafe {
            let mut pt = POINT { x: 0, y: 0 };
            if GetCursorPos(&mut pt) != 0 {
                Some((pt.x, pt.y))
            } else {
                None
            }
        }
    }

    pub fn get_window_rect(hwnd: isize) -> Option<PhysicalRect> {
        unsafe {
            let mut rc: RECT = std::mem::zeroed();
            if GetWindowRect(hwnd as HWND, &mut rc) != 0 {
                Some(PhysicalRect {
                    left: rc.left,
                    top: rc.top,
                    right: rc.right,
                    bottom: rc.bottom,
                })
            } else {
                None
            }
        }
    }

    fn monitor_details_from_hmonitor(hmon: HMONITOR) -> Option<MonitorDetails> {
        if hmon.is_null() {
            return None;
        }
        unsafe {
            let mut info: MONITORINFOEXW = std::mem::zeroed();
            info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
            if GetMonitorInfoW(hmon, &mut info as *mut _ as *mut _) == 0 {
                return None;
            }
            let len = info
                .szDevice
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(info.szDevice.len());
            let device_name = String::from_utf16_lossy(&info.szDevice[..len]);

            let mut dpi_x = 96u32;
            let mut dpi_y = 96u32;
            let dpi_hr = GetDpiForMonitor(hmon, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y);
            let scale = if dpi_hr == 0 && dpi_x > 0 {
                dpi_x as f64 / 96.0
            } else {
                1.0
            };

            Some(MonitorDetails {
                device_name,
                rc_monitor: PhysicalRect {
                    left: info.monitorInfo.rcMonitor.left,
                    top: info.monitorInfo.rcMonitor.top,
                    right: info.monitorInfo.rcMonitor.right,
                    bottom: info.monitorInfo.rcMonitor.bottom,
                },
                rc_work: PhysicalRect {
                    left: info.monitorInfo.rcWork.left,
                    top: info.monitorInfo.rcWork.top,
                    right: info.monitorInfo.rcWork.right,
                    bottom: info.monitorInfo.rcWork.bottom,
                },
                scale,
            })
        }
    }

    pub fn get_monitor_from_point(x: i32, y: i32) -> Option<MonitorDetails> {
        unsafe {
            let hmon = MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONEAREST);
            monitor_details_from_hmonitor(hmon)
        }
    }

    pub fn get_monitor_from_hwnd(hwnd: isize) -> Option<MonitorDetails> {
        unsafe {
            let hmon = MonitorFromWindow(hwnd as HWND, MONITOR_DEFAULTTONEAREST);
            monitor_details_from_hmonitor(hmon)
        }
    }

    pub fn get_primary_monitor() -> Option<MonitorDetails> {
        unsafe {
            let hmon = MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY);
            monitor_details_from_hmonitor(hmon)
        }
    }

    unsafe extern "system" fn enum_monitors_proc(
        hmon: HMONITOR,
        _hdc: HDC,
        _lprect: *mut RECT,
        lparam: LPARAM,
    ) -> BOOL {
        let out = &mut *(lparam as *mut Vec<MonitorDetails>);
        if let Some(detail) = monitor_details_from_hmonitor(hmon) {
            out.push(detail);
        }
        1
    }

    pub fn list_monitors() -> Vec<MonitorDetails> {
        let mut monitors = Vec::new();
        unsafe {
            EnumDisplayMonitors(
                std::ptr::null_mut(),
                std::ptr::null(),
                Some(enum_monitors_proc),
                &mut monitors as *mut _ as LPARAM,
            );
        }
        monitors
    }

    pub fn get_monitor_by_name_or_primary(name: Option<&str>) -> Option<MonitorDetails> {
        if let Some(target) = name {
            if let Some(found) = list_monitors()
                .into_iter()
                .find(|m| m.device_name.eq_ignore_ascii_case(target))
            {
                return Some(found);
            }
        }
        get_primary_monitor()
    }

    unsafe extern "system" fn low_level_mouse_proc(
        code: i32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if code >= 0 {
            let msg = wparam as u32;
            if matches!(
                msg,
                WM_LBUTTONDOWN | WM_RBUTTONDOWN | WM_MBUTTONDOWN | WM_NCLBUTTONDOWN | WM_NCRBUTTONDOWN
            ) {
                let info = &*(lparam as *const MSLLHOOKSTRUCT);
                let x = info.pt.x;
                let y = info.pt.y;
                if let Some(ctx_guard) = ACTIVE_HOOK_CONTEXT.get() {
                    if let Ok(opt) = ctx_guard.try_lock() {
                        if let Some((rects_arc, cb_arc)) = opt.as_ref() {
                            let inside = rects_arc
                                .try_lock()
                                .map(|rects| rects.iter().any(|r| r.contains_point(x, y)))
                                .unwrap_or(true);
                            if !inside {
                                if let Some(cb) = cb_arc.try_lock().ok().and_then(|c| c.clone()) {
                                    std::thread::spawn(move || cb());
                                }
                            }
                        }
                    }
                }
            }
        }
        CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam)
    }

    pub fn update_outside_click_rects(rects: Vec<PhysicalRect>) {
        if let Some(state_cell) = OUTSIDE_HOOK.get() {
            if let Ok(state) = state_cell.lock() {
                *state.rects.lock().unwrap_or_else(|p| p.into_inner()) = rects;
            }
        }
    }

    pub fn set_outside_click_hook(
        enabled: bool,
        rects: Vec<PhysicalRect>,
        callback: Arc<dyn Fn() + Send + Sync>,
    ) {
        let cell = OUTSIDE_HOOK.get_or_init(|| {
            Mutex::new(OutsideHookState {
                enabled: false,
                thread_id: 0,
                join: None,
                rects: Arc::new(Mutex::new(Vec::new())),
                callback: Arc::new(Mutex::new(None)),
            })
        });

        let mut state = cell.lock().unwrap_or_else(|p| p.into_inner());
        *state.rects.lock().unwrap_or_else(|p| p.into_inner()) = rects;
        *state.callback.lock().unwrap_or_else(|p| p.into_inner()) = Some(callback);

        if enabled && !state.enabled {
            let rects_clone = state.rects.clone();
            let cb_clone = state.callback.clone();
            let active_ctx = ACTIVE_HOOK_CONTEXT.get_or_init(|| Mutex::new(None));
            *active_ctx.lock().unwrap_or_else(|p| p.into_inner()) =
                Some((rects_clone, cb_clone));

            let (tx, rx) = std::sync::mpsc::sync_channel::<u32>(1);
            if let Ok(join) = std::thread::Builder::new()
                .name("seecue-mouse-hook".to_string())
                .spawn(move || unsafe {
                    let tid = GetCurrentThreadId();
                    let hook: HHOOK =
                        SetWindowsHookExW(WH_MOUSE_LL, Some(low_level_mouse_proc), std::ptr::null_mut(), 0);
                    if hook.is_null() {
                        if let Some(active_ctx) = ACTIVE_HOOK_CONTEXT.get() {
                            *active_ctx.lock().unwrap_or_else(|p| p.into_inner()) = None;
                        }
                        let _ = tx.send(0);
                        return;
                    }
                    // Ensure thread message queue exists before handing tid to caller
                    let mut init_msg: MSG = std::mem::zeroed();
                    PeekMessageW(&mut init_msg, std::ptr::null_mut(), WM_USER, WM_USER, PM_NOREMOVE);
                    let _ = tx.send(tid);
                    let mut msg: MSG = std::mem::zeroed();
                    while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {}
                    UnhookWindowsHookEx(hook);
                })
            {
                let tid = rx.recv().unwrap_or(0);
                if tid != 0 {
                    state.enabled = true;
                    state.thread_id = tid;
                    state.join = Some(join);
                } else {
                    if let Some(active_ctx) = ACTIVE_HOOK_CONTEXT.get() {
                        *active_ctx.lock().unwrap_or_else(|p| p.into_inner()) = None;
                    }
                    let _ = join.join();
                }
            } else if let Some(active_ctx) = ACTIVE_HOOK_CONTEXT.get() {
                *active_ctx.lock().unwrap_or_else(|p| p.into_inner()) = None;
            }
        } else if !enabled && state.enabled {
            let tid = state.thread_id;
            state.enabled = false;
            state.thread_id = 0;
            let join = state.join.take();
            if let Some(active_ctx) = ACTIVE_HOOK_CONTEXT.get() {
                *active_ctx.lock().unwrap_or_else(|p| p.into_inner()) = None;
            }
            // Release OUTSIDE_HOOK lock before posting quit and joining the hook thread
            drop(state);
            if tid != 0 {
                for _ in 0..20 {
                    let posted = unsafe { PostThreadMessageW(tid, WM_QUIT, 0, 0) != 0 };
                    if posted {
                        break;
                    }
                    if join.as_ref().map(|j| j.is_finished()).unwrap_or(true) {
                        break;
                    }
                    std::thread::sleep(std::time::Duration::from_millis(5));
                }
            }
            if let Some(j) = join {
                let _ = j.join();
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use super::*;
    use std::sync::Arc;

    pub struct SingleInstanceGuard;

    impl SingleInstanceGuard {
        pub fn release(&self) {}
    }

    pub fn acquire_single_instance_or_wake() -> Option<SingleInstanceGuard> {
        Some(SingleInstanceGuard)
    }
    pub fn set_display_change_callback(_cb: Arc<dyn Fn() + Send + Sync>) {}
    pub fn set_wake_main_callback(_cb: Arc<dyn Fn() + Send + Sync>) {}
    pub fn is_window_on_current_thread(_hwnd: isize) -> bool {
        true
    }
    pub fn install_main_wake_subclass(_hwnd: isize) {}
    pub fn apply_non_activating_tool_window(_hwnd: isize, _listen_display_change: bool) {}
    pub fn set_window_allow_focus(_hwnd: isize, _allow: bool, _own_hwnds: &[isize]) {}
    pub fn show_window_no_activate(_hwnd: isize, _rect: PhysicalRect) {}
    pub fn move_resize_window_no_activate(_hwnd: isize, _rect: PhysicalRect) {}
    pub fn hide_window_native(_hwnd: isize) {}
    pub fn show_window_no_activate_only(_hwnd: isize) {}
    pub fn get_client_size(_hwnd: isize) -> Option<(i32, i32)> {
        None
    }
    pub fn sync_child_windows_no_activate(
        _parent_hwnd: isize,
        _width: i32,
        _height: i32,
        _show: bool,
    ) {
    }
    pub fn set_exclude_from_capture(_hwnd: isize, _exclude: bool) -> bool {
        false
    }
    pub fn get_cursor_pos() -> Option<(i32, i32)> {
        None
    }
    pub fn get_window_rect(_hwnd: isize) -> Option<PhysicalRect> {
        None
    }
    pub fn get_monitor_from_point(_x: i32, _y: i32) -> Option<MonitorDetails> {
        None
    }
    pub fn get_monitor_from_hwnd(_hwnd: isize) -> Option<MonitorDetails> {
        None
    }
    pub fn get_primary_monitor() -> Option<MonitorDetails> {
        None
    }
    pub fn get_monitor_by_name_or_primary(_name: Option<&str>) -> Option<MonitorDetails> {
        None
    }
    pub fn update_outside_click_rects(_rects: Vec<PhysicalRect>) {}
    pub fn set_outside_click_hook(
        _enabled: bool,
        _rects: Vec<PhysicalRect>,
        _callback: Arc<dyn Fn() + Send + Sync>,
    ) {
    }
}

pub use imp::*;
