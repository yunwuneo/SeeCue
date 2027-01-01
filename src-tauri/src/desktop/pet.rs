use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

use crate::desktop::capture::{self, CapturedImageSlot, CapturedImageSource};
use crate::desktop::hotkey::{self, HotkeyState};
use crate::desktop::sidecar;
use crate::desktop::tray;
use crate::desktop::win32_window::{
    self, PersistedPetState, PhysicalRect, CONSENT_LOGICAL_H, CONSENT_LOGICAL_W, ORB_LOGICAL_H,
    ORB_LOGICAL_W, PANEL_DEFAULT_CONTENT_H, PANEL_LOGICAL_W, PANEL_MAX_CONTENT_H,
    PANEL_MIN_CONTENT_H, PANEL_SHADOW_PAD,
};

pub const LABEL_MAIN: &str = "main";
pub const LABEL_ORB: &str = "pet-orb";
pub const LABEL_PANEL: &str = "pet-panel";
pub const LABEL_CONSENT: &str = "pet-consent";

pub const EVT_STATE_CHANGED: &str = "seecue://pet-state-changed";
pub const EVT_CAPTURED: &str = "seecue://pet-captured";
pub const EVT_ORB_MOOD: &str = "seecue://pet-orb-mood";
pub const EVT_CONSENT_REVOKED: &str = "seecue://pet-consent-revoked";
pub const EVT_CONSENT_CONTEXT: &str = "seecue://pet-consent-context";
pub const EVT_MAIN_HANDOFF: &str = "seecue://pet-main-handoff";
pub const EVT_SYNC: &str = "seecue://pet-sync";
pub const EVT_PANEL_HIDDEN: &str = "seecue://pet-panel-hidden";
pub const EVT_OUTSIDE_CLICK: &str = "seecue://pet-outside-click";
pub const EVT_CAPTURE_ERROR: &str = "seecue://pet-capture-error";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PetStateSnapshot {
    pub visible: bool,
    pub hotkey_registered: bool,
    pub hotkey_label: String,
    pub panel_open: bool,
    pub has_capture: bool,
    pub capture_id: Option<String>,
    pub capture_source: Option<String>,
    pub frontmost_app: Option<String>,
    pub mood: String,
    pub analyzing_in_background: bool,
    pub privacy_locked: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PetCapturePayload {
    pub capture_id: String,
    pub source: String,
    pub frontmost_app: Option<String>,
    pub width: u32,
    pub height: u32,
    pub captured_at: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PetOrbMoodPayload {
    pub mood: String,
    pub analyzing_in_background: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConsentContextPayload {
    pub read_only: bool,
    pub pending_summon: bool,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PetSyncPayload {
    pub kind: String,
    pub payload: Option<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ComplianceStatusDto {
    privacy_policy_accepted: bool,
    desktop_capture_consented: bool,
    #[allow(dead_code)]
    ai_consent_state: Option<String>,
}

struct DragSession {
    offset_x: i32,
    offset_y: i32,
    orb_w: i32,
    orb_h: i32,
}

struct PetInner {
    visible: bool,
    panel_open: bool,
    panel_content_height: f64,
    panel_focusable: bool,
    orb_mood: String,
    analyzing_in_background: bool,
    has_unread_result: bool,
    privacy_locked: bool,
    revocation_epoch: u64,
    capture_in_flight: bool,
    capture_slot: Option<CapturedImageSlot>,
    last_summon_monitor: Option<String>,
    pending_consent: Option<ConsentContextPayload>,
    pending_handoff: Option<serde_json::Value>,
    drag_session: Option<DragSession>,
    persisted: PersistedPetState,
    outside_dismiss_enabled: bool,
}

impl Default for PetInner {
    fn default() -> Self {
        Self {
            visible: true,
            panel_open: false,
            panel_content_height: PANEL_DEFAULT_CONTENT_H,
            panel_focusable: false,
            orb_mood: "idle".to_string(),
            analyzing_in_background: false,
            has_unread_result: false,
            privacy_locked: false,
            revocation_epoch: 0,
            capture_in_flight: false,
            capture_slot: None,
            last_summon_monitor: None,
            pending_consent: None,
            pending_handoff: None,
            drag_session: None,
            persisted: PersistedPetState::default(),
            outside_dismiss_enabled: false,
        }
    }
}

static WINDOW_CREATE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn run_on_window_thread<F>(app: &AppHandle, hwnd: isize, f: F)
where
    F: FnOnce() + Send + 'static,
{
    if win32_window::is_window_on_current_thread(hwnd) {
        f();
        return;
    }
    let (tx, rx) = std::sync::mpsc::sync_channel::<()>(1);
    if let Err(err) = app.run_on_main_thread(move || {
        f();
        let _ = tx.send(());
    }) {
        eprintln!("[seecue-pet] run_on_main_thread failed: {err}");
        return;
    }
    let _ = rx.recv_timeout(Duration::from_secs(2));
}

fn sync_webview_state(
    win: &WebviewWindow,
    hwnd: isize,
    visible: Option<bool>,
    fallback_size: Option<(i32, i32)>,
    show_children: bool,
) {
    #[cfg(target_os = "windows")]
    {
        let _ = win.with_webview(move |wv| {
            let controller = wv.controller();
            unsafe {
                let size = win32_window::get_client_size(hwnd)
                    .filter(|&(w, h)| w > 0 && h > 0)
                    .or_else(|| fallback_size.filter(|&(w, h)| w > 0 && h > 0));
                if let Some((w, h)) = size {
                    let _ = controller.SetBounds(windows::Win32::Foundation::RECT {
                        left: 0,
                        top: 0,
                        right: w,
                        bottom: h,
                    });
                    win32_window::sync_child_windows_no_activate(hwnd, w, h, show_children);
                }
                if let Some(vis) = visible {
                    let _ = controller.SetIsVisible(vis);
                }
            }
        });
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (win, hwnd, visible, fallback_size, show_children);
    }
}

fn show_pet_window_no_activate(app: &AppHandle, win: &WebviewWindow, rect: Option<PhysicalRect>) {
    if let Some(hwnd) = window_hwnd_isize(win) {
        let fallback_size = rect.map(|r| (r.width(), r.height()));
        run_on_window_thread(app, hwnd, move || {
            if let Some(r) = rect {
                win32_window::show_window_no_activate(hwnd, r);
            } else {
                win32_window::show_window_no_activate_only(hwnd);
            }
            if let Some((w, h)) = win32_window::get_client_size(hwnd)
                .filter(|&(w, h)| w > 0 && h > 0)
                .or_else(|| fallback_size.filter(|&(w, h)| w > 0 && h > 0))
            {
                win32_window::sync_child_windows_no_activate(hwnd, w, h, true);
            }
        });
        sync_webview_state(win, hwnd, Some(true), fallback_size, true);
    } else {
        let _ = win.show();
    }
}

fn move_resize_pet_window_no_activate(
    app: &AppHandle,
    win: &WebviewWindow,
    rect: PhysicalRect,
    force_webview_sync: bool,
) {
    if let Some(hwnd) = window_hwnd_isize(win) {
        let new_size = (rect.width(), rect.height());
        let size_changed = win32_window::get_window_rect(hwnd)
            .map(|r| (r.width(), r.height()) != new_size)
            .unwrap_or(true);
        let should_sync = force_webview_sync || size_changed;
        run_on_window_thread(app, hwnd, move || {
            win32_window::move_resize_window_no_activate(hwnd, rect);
            if should_sync {
                if let Some((w, h)) = win32_window::get_client_size(hwnd)
                    .filter(|&(w, h)| w > 0 && h > 0)
                    .or_else(|| (new_size.0 > 0 && new_size.1 > 0).then_some(new_size))
                {
                    win32_window::sync_child_windows_no_activate(hwnd, w, h, false);
                }
            }
        });
        if should_sync {
            sync_webview_state(win, hwnd, None, Some(new_size), false);
        }
    }
}

fn hide_pet_window(app: &AppHandle, win: &WebviewWindow) {
    if let Some(hwnd) = window_hwnd_isize(win) {
        run_on_window_thread(app, hwnd, move || {
            win32_window::hide_window_native(hwnd);
        });
        sync_webview_state(win, hwnd, Some(false), None, false);
    } else {
        let _ = win.hide();
    }
}

#[derive(Default)]
pub struct DesktopPetState {
    inner: Mutex<PetInner>,
}

impl DesktopPetState {
    pub fn snapshot(&self, hotkey_registered: bool) -> PetStateSnapshot {
        let inner = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        PetStateSnapshot {
            visible: inner.visible,
            hotkey_registered,
            hotkey_label: hotkey::HOTKEY_LABEL.to_string(),
            panel_open: inner.panel_open,
            has_capture: inner.capture_slot.is_some(),
            capture_id: inner.capture_slot.as_ref().map(|s| s.capture_id.clone()),
            capture_source: inner
                .capture_slot
                .as_ref()
                .map(|s| s.source.as_str().to_string()),
            frontmost_app: inner
                .capture_slot
                .as_ref()
                .and_then(|s| s.frontmost_app.clone()),
            mood: inner.orb_mood.clone(),
            analyzing_in_background: inner.analyzing_in_background,
            privacy_locked: inner.privacy_locked,
        }
    }

    pub fn is_visible(&self) -> bool {
        self.inner
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .visible
    }
}

pub fn init_from_disk(app: &AppHandle) {
    let loaded = win32_window::load_persisted_pet_state(app);
    let pet_state = app.state::<DesktopPetState>();
    let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
    inner.visible = loaded.visible;
    inner.persisted = loaded;
}

fn emit_state_changed(app: &AppHandle) {
    let hotkey_reg = app.state::<HotkeyState>().is_registered();
    let snap = app.state::<DesktopPetState>().snapshot(hotkey_reg);
    let _ = app.emit(EVT_STATE_CHANGED, snap);
}

fn refresh_tray(app: &AppHandle) {
    let hotkey_reg = app.state::<HotkeyState>().is_registered();
    let visible = app.state::<DesktopPetState>().is_visible();
    let ready = app.state::<sidecar::SidecarState>().bound_port().is_some();
    tray::update_tray_menu(app, hotkey_reg, visible, ready);
}

fn window_hwnd_isize(window: &WebviewWindow) -> Option<isize> {
    #[cfg(target_os = "windows")]
    {
        window.hwnd().ok().map(|h| h.0 as isize)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = window;
        None
    }
}

fn collect_all_own_hwnds(app: &AppHandle) -> (Option<isize>, Vec<isize>) {
    let main_hwnd = app.get_webview_window(LABEL_MAIN).and_then(|w| window_hwnd_isize(&w));
    let mut aux = Vec::new();
    for label in [LABEL_ORB, LABEL_PANEL, LABEL_CONSENT] {
        if let Some(h) = app.get_webview_window(label).and_then(|w| window_hwnd_isize(&w)) {
            aux.push(h);
        }
    }
    (main_hwnd, aux)
}

fn collect_orb_panel_rects(app: &AppHandle) -> Vec<PhysicalRect> {
    let mut rects = Vec::new();
    for label in [LABEL_ORB, LABEL_PANEL] {
        if let Some(win) = app.get_webview_window(label) {
            if let Some(hwnd) = window_hwnd_isize(&win) {
                if let Some(r) = win32_window::get_window_rect(hwnd) {
                    rects.push(r);
                }
            }
        }
    }
    rects
}

fn sync_outside_click_hook(app: &AppHandle) {
    let should_enable = {
        let pet_state = app.state::<DesktopPetState>();
        let inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.panel_open && inner.outside_dismiss_enabled
    };
    let rects = if should_enable {
        collect_orb_panel_rects(app)
    } else {
        Vec::new()
    };
    let handle = app.clone();
    win32_window::set_outside_click_hook(
        should_enable,
        rects,
        Arc::new(move || {
            let _ = handle.emit(EVT_OUTSIDE_CLICK, serde_json::json!({}));
        }),
    );
}

fn ensure_pet_window_from_url(
    app: &AppHandle,
    label: &str,
    bootstrap_url: &str,
) -> Result<WebviewWindow, String> {
    let _create_guard = WINDOW_CREATE_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(|p| p.into_inner());

    if let Some(existing) = app.get_webview_window(label) {
        return Ok(existing);
    }

    let parsed = Url::parse(bootstrap_url).map_err(|e| format!("无效的启动地址：{e}"))?;
    let nav_handle = app.clone();
    let new_win_handle = app.clone();

    let (init_role, transparent, w, h, title, decorations, skip_taskbar, resizable) = match label {
        LABEL_ORB => (
            "orb",
            true,
            ORB_LOGICAL_W,
            ORB_LOGICAL_H,
            "SeeCue Pet",
            false,
            true,
            false,
        ),
        LABEL_PANEL => (
            "panel",
            true,
            PANEL_LOGICAL_W,
            PANEL_DEFAULT_CONTENT_H + PANEL_SHADOW_PAD * 2.0,
            "SeeCue Quick Cue",
            false,
            true,
            false,
        ),
        LABEL_CONSENT => (
            "consent",
            false,
            CONSENT_LOGICAL_W,
            CONSENT_LOGICAL_H,
            "SeeCue · 隐私与授权",
            true,
            false,
            false,
        ),
        _ => return Err(format!("未知窗口标识：{label}")),
    };

    let builder = WebviewWindowBuilder::new(app, label, WebviewUrl::External(parsed))
        .title(title)
        .inner_size(w, h)
        .decorations(decorations)
        .transparent(transparent)
        .shadow(!transparent)
        .always_on_top(true)
        .skip_taskbar(skip_taskbar)
        .focused(false)
        .visible(false)
        .resizable(resizable)
        .initialization_script(&win32_window::pet_init_script(init_role, transparent))
        .on_navigation(move |url| {
            let allowed = sidecar::is_allowed_pet_navigation(&nav_handle, url);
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

    let win = match builder.build() {
        Ok(w) => w,
        Err(err) => {
            if let Some(existing) = app.get_webview_window(label) {
                return Ok(existing);
            }
            return Err(format!("创建窗口 {label} 失败：{err}"));
        }
    };

    if let Some(hwnd) = window_hwnd_isize(&win) {
        if transparent {
            let listen_display_change = label == LABEL_ORB;
            run_on_window_thread(app, hwnd, move || {
                win32_window::apply_non_activating_tool_window(hwnd, listen_display_change);
            });
        }
    }

    Ok(win)
}

async fn ensure_pet_window_async(
    app: &AppHandle,
    label: &str,
    route: &str,
) -> Result<WebviewWindow, String> {
    if let Some(existing) = app.get_webview_window(label) {
        return Ok(existing);
    }
    let url = sidecar::issue_bootstrap_url_async(app, route).await?;
    ensure_pet_window_from_url(app, label, &url)
}

fn ensure_pet_window_blocking(
    app: &AppHandle,
    label: &str,
    route: &str,
) -> Result<WebviewWindow, String> {
    if let Some(existing) = app.get_webview_window(label) {
        return Ok(existing);
    }
    let url = sidecar::issue_bootstrap_url(app, route)?;
    ensure_pet_window_from_url(app, label, &url)
}

async fn fetch_compliance_status_async(app: &AppHandle) -> Result<ComplianceStatusDto, String> {
    let (port, token) = sidecar::sidecar_port_and_token(app)?;
    let url = format!("http://127.0.0.1:{port}/api/settings/compliance");
    let client = sidecar::build_local_http_client(Duration::from_secs(3))?;
    let resp = client
        .get(&url)
        .header("X-NewMeet-Token", &token)
        .send()
        .await
        .map_err(|e| format!("读取隐私授权状态失败：{e}"))?;
    if !resp.status().is_success() {
        return Err(format!("读取隐私授权状态失败：HTTP {}", resp.status()));
    }
    resp.json::<ComplianceStatusDto>()
        .await
        .map_err(|e| format!("解析隐私授权状态失败：{e}"))
}

fn position_and_show_orb(app: &AppHandle) -> Result<(), String> {
    let (persisted, visible) = {
        let pet_state = app.state::<DesktopPetState>();
        let inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        (inner.persisted.clone(), inner.visible)
    };
    if !visible {
        if let Some(orb) = app.get_webview_window(LABEL_ORB) {
            hide_pet_window(app, &orb);
        }
        return Ok(());
    }

    let mon = win32_window::get_monitor_by_name_or_primary(persisted.monitor_name.as_deref())
        .ok_or_else(|| "无法获取显示器信息".to_string())?;
    let rect = win32_window::compute_orb_rect(&persisted, &mon);

    if let Some(orb) = app.get_webview_window(LABEL_ORB) {
        show_pet_window_no_activate(app, &orb, Some(rect));
    }
    Ok(())
}

fn anchor_panel_rect(app: &AppHandle, content_h: f64) -> Option<PhysicalRect> {
    let orb_rect = app
        .get_webview_window(LABEL_ORB)
        .and_then(|w| window_hwnd_isize(&w))
        .and_then(win32_window::get_window_rect);

    let (anchor_rect, mon) = if let Some(or) = orb_rect {
        let mon = win32_window::get_monitor_from_point(or.center_x(), or.center_y())
            .or_else(win32_window::get_primary_monitor)?;
        (or, mon)
    } else {
        let persisted = {
            let pet_state = app.state::<DesktopPetState>();
            let inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
            inner.persisted.clone()
        };
        let mon = win32_window::get_monitor_by_name_or_primary(persisted.monitor_name.as_deref())?;
        (win32_window::compute_orb_rect(&persisted, &mon), mon)
    };

    Some(win32_window::compute_panel_rect(anchor_rect, &mon, content_h))
}

fn show_panel_no_activate(app: &AppHandle) {
    let content_h = {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.panel_open = true;
        inner.has_unread_result = false;
        inner.panel_content_height
    };
    if let Some(panel) = app.get_webview_window(LABEL_PANEL) {
        let rect = anchor_panel_rect(app, content_h);
        show_pet_window_no_activate(app, &panel, rect);
    }
    sync_outside_click_hook(app);
    emit_state_changed(app);
}

fn hide_panel_internal(app: &AppHandle, clear_capture_if_idle: bool) {
    let (panel_hwnd, cleared, own_hwnds) = {
        let (main_h, aux) = collect_all_own_hwnds(app);
        let mut all = aux;
        if let Some(m) = main_h {
            all.push(m);
        }

        let panel_hwnd = app
            .get_webview_window(LABEL_PANEL)
            .and_then(|w| window_hwnd_isize(&w));
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.panel_open = false;
        inner.panel_focusable = false;
        inner.outside_dismiss_enabled = false;
        let mut cleared = false;
        if clear_capture_if_idle && !inner.analyzing_in_background && inner.capture_slot.is_some() {
            capture::clear_capture_slot(&mut inner.capture_slot);
            inner.has_unread_result = false;
            cleared = true;
        }
        (panel_hwnd, cleared, all)
    };

    if let Some(panel) = app.get_webview_window(LABEL_PANEL) {
        if let Some(hwnd) = panel_hwnd {
            run_on_window_thread(app, hwnd, move || {
                win32_window::set_window_allow_focus(hwnd, false, &own_hwnds);
            });
        }
        hide_pet_window(app, &panel);
    }
    sync_outside_click_hook(app);
    let _ = app.emit(
        EVT_PANEL_HIDDEN,
        serde_json::json!({ "clearedCapture": cleared }),
    );
    emit_state_changed(app);
}

pub fn reposition_for_display_change(app: &AppHandle) {
    {
        let pet_state = app.state::<DesktopPetState>();
        let inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        if inner.drag_session.is_some() {
            return;
        }
    }
    let _ = position_and_show_orb(app);
    let (panel_open, content_h) = {
        let pet_state = app.state::<DesktopPetState>();
        let inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        (inner.panel_open, inner.panel_content_height)
    };
    if panel_open {
        if let Some(panel) = app.get_webview_window(LABEL_PANEL) {
            if let Some(rect) = anchor_panel_rect(app, content_h) {
                move_resize_pet_window_no_activate(app, &panel, rect, true);
            }
        }
        win32_window::update_outside_click_rects(collect_orb_panel_rects(app));
    }
}

pub fn on_sidecar_ready(app: &AppHandle) {
    init_from_disk(app);
    refresh_tray(app);

    let app_for_display = app.clone();
    win32_window::set_display_change_callback(Arc::new(move || {
        reposition_for_display_change(&app_for_display);
    }));

    // Pre-create pet-orb (hidden -> positioned -> shown no-activate if visible)
    match ensure_pet_window_blocking(app, LABEL_ORB, "/desktop-pet/orb") {
        Ok(_) => {
            let _ = position_and_show_orb(app);
        }
        Err(err) => {
            eprintln!("[seecue-pet] Failed to pre-create pet-orb: {err}");
        }
    }

    // Pre-create pet-panel hidden so first summon is instant without flash
    if let Err(err) = ensure_pet_window_blocking(app, LABEL_PANEL, "/desktop-pet/panel") {
        eprintln!("[seecue-pet] Failed to pre-create pet-panel: {err}");
    }

    emit_state_changed(app);
}

pub fn shutdown_pet_runtime(app: &AppHandle) {
    // 1. Zero-wipe capture memory buffer
    {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.revocation_epoch = inner.revocation_epoch.wrapping_add(1);
        capture::clear_capture_slot(&mut inner.capture_slot);
        inner.analyzing_in_background = false;
        inner.has_unread_result = false;
        inner.pending_consent = None;
        inner.pending_handoff = None;
        inner.panel_open = false;
        inner.outside_dismiss_enabled = false;
    }

    // 2. Tear down scoped mouse hook
    win32_window::set_outside_click_hook(false, Vec::new(), Arc::new(|| {}));

    // 3. Stop global hotkey listener thread
    let hotkey_state = app.state::<HotkeyState>();
    hotkey::stop_hotkey_listener(&hotkey_state);

    // 4. Remove tray icon
    tray::remove_tray(app);

    // 5. Close auxiliary windows
    for label in [LABEL_CONSENT, LABEL_PANEL, LABEL_ORB] {
        if let Some(win) = app.get_webview_window(label) {
            let _ = win.destroy();
        }
    }
}

pub fn handle_auxiliary_close_requested(app: &AppHandle, label: &str) {
    match label {
        LABEL_ORB => {
            // Ignore Alt+F4 on orb so it stays alive
        }
        LABEL_PANEL => {
            hide_panel_internal(app, true);
        }
        LABEL_CONSENT => {
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = finish_consent_internal(&handle, false).await;
            });
        }
        _ => {}
    }
}

pub fn open_main_window_internal(app: &AppHandle, handoff: Option<serde_json::Value>) {
    if let Some(payload) = handoff {
        {
            let pet_state = app.state::<DesktopPetState>();
            let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
            inner.pending_handoff = Some(payload.clone());
        }
        let _ = app.emit_to(LABEL_MAIN, EVT_MAIN_HANDOFF, payload);
    }

    if let Some(main) = app.get_webview_window(LABEL_MAIN) {
        let _ = main.unminimize();
        let _ = main.show();
        let _ = main.set_focus();
    }
}

fn resolve_target_monitor(app: &AppHandle, from_cursor: bool) -> Option<win32_window::MonitorDetails> {
    if from_cursor {
        if let Some((cx, cy)) = win32_window::get_cursor_pos() {
            if let Some(mon) = win32_window::get_monitor_from_point(cx, cy) {
                return Some(mon);
            }
        }
    }
    if let Some(orb) = app.get_webview_window(LABEL_ORB) {
        if let Some(hwnd) = window_hwnd_isize(&orb) {
            if let Some(mon) = win32_window::get_monitor_from_hwnd(hwnd) {
                return Some(mon);
            }
        }
    }
    let last_name = {
        let pet_state = app.state::<DesktopPetState>();
        let inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.last_summon_monitor.clone()
    };
    win32_window::get_monitor_by_name_or_primary(last_name.as_deref())
}

async fn open_consent_window_internal(
    app: &AppHandle,
    read_only: bool,
    pending_summon: bool,
    reason: String,
) -> Result<(), String> {
    let ctx = ConsentContextPayload {
        read_only,
        pending_summon,
        reason,
    };
    {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.pending_consent = Some(ctx.clone());
    }

    let win = ensure_pet_window_async(app, LABEL_CONSENT, "/desktop-pet/consent").await?;
    if let Some(mon) = resolve_target_monitor(app, false) {
        let rect = win32_window::compute_centered_rect(&mon, CONSENT_LOGICAL_W, CONSENT_LOGICAL_H);
        if let Some(hwnd) = window_hwnd_isize(&win) {
            let fallback_size = (rect.width(), rect.height());
            run_on_window_thread(app, hwnd, move || {
                #[cfg(target_os = "windows")]
                unsafe {
                    use windows_sys::Win32::Foundation::HWND;
                    use windows_sys::Win32::UI::WindowsAndMessaging::{
                        SetWindowPos, HWND_TOPMOST, SWP_SHOWWINDOW,
                    };
                    SetWindowPos(
                        hwnd as HWND,
                        HWND_TOPMOST,
                        rect.left,
                        rect.top,
                        rect.width(),
                        rect.height(),
                        SWP_SHOWWINDOW,
                    );
                }
                #[cfg(not(target_os = "windows"))]
                {
                    let _ = rect;
                }
            });
            sync_webview_state(&win, hwnd, Some(true), Some(fallback_size), true);
        }
    }
    let _ = win.show();
    let _ = win.set_focus();
    let _ = app.emit_to(LABEL_CONSENT, EVT_CONSENT_CONTEXT, ctx);
    Ok(())
}

async fn finish_consent_internal(app: &AppHandle, accepted: bool) -> Result<(), String> {
    let pending = {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.pending_consent.take()
    };

    if let Some(win) = app.get_webview_window(LABEL_CONSENT) {
        hide_pet_window(app, &win);
    }

    if accepted {
        if let Some(ctx) = pending {
            if ctx.pending_summon && !ctx.read_only {
                let _ = tauri::async_runtime::spawn_blocking(|| {
                    std::thread::sleep(Duration::from_millis(180));
                })
                .await;
                let _ = summon_and_capture_async(app, true).await;
            }
        }
    }
    Ok(())
}

pub async fn summon_and_capture_async(
    app: &AppHandle,
    from_cursor: bool,
) -> Result<Option<PetCapturePayload>, String> {
    // 1. Check privacy lock & single-flight guard
    let start_epoch = {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        if inner.privacy_locked {
            return Err("当前处于隐私锁定状态（例如正在恢复备份），已暂停截屏".to_string());
        }
        if inner.capture_in_flight {
            return Ok(None);
        }
        inner.capture_in_flight = true;
        inner.revocation_epoch
    };

    let result = summon_and_capture_inner(app, from_cursor, start_epoch).await;

    {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.capture_in_flight = false;
    }

    if let Err(ref err) = result {
        let _ = app.emit(EVT_CAPTURE_ERROR, serde_json::json!({ "message": err }));
    }

    result
}

async fn summon_and_capture_inner(
    app: &AppHandle,
    from_cursor: bool,
    start_epoch: u64,
) -> Result<Option<PetCapturePayload>, String> {
    // 2. Single-shot foreground social app detection BEFORE any SeeCue window takes focus
    let own_pid = std::process::id();
    let detected_app = capture::detect_frontmost_social_app(own_pid);

    // 3. Authoritative Stage-2 compliance verification against Sidecar
    let compliance = fetch_compliance_status_async(app).await?;
    // Re-check lock/revocation epoch before opening consent window or capturing screen pixels
    {
        let pet_state = app.state::<DesktopPetState>();
        let inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        if inner.privacy_locked || inner.revocation_epoch != start_epoch {
            return Ok(None);
        }
    }
    if !compliance.privacy_policy_accepted {
        // Discard detected app when not consented
        let _ = detected_app;
        open_consent_window_internal(app, false, true, "privacy_policy_required".to_string()).await?;
        return Ok(None);
    }
    if !compliance.desktop_capture_consented {
        let _ = detected_app;
        open_consent_window_internal(app, false, true, "desktop_capture_required".to_string())
            .await?;
        return Ok(None);
    }

    // 4. Determine target monitor
    let mon = resolve_target_monitor(app, from_cursor)
        .ok_or_else(|| "无法定位目标显示器".to_string())?;
    {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.last_summon_monitor = Some(mon.device_name.clone());
    }

    // 5. Ensure pet-panel exists before capture (still hidden)
    let _ = ensure_pet_window_async(app, LABEL_PANEL, "/desktop-pet/panel").await?;

    // 6. Execute single-monitor capture with RAII exclusion guard on blocking thread
    let (main_hwnd, aux_hwnds) = collect_all_own_hwnds(app);
    let target_rect = mon.rc_monitor;

    let mut slot = tauri::async_runtime::spawn_blocking(move || {
        capture::capture_monitor_to_slot(target_rect, detected_app, main_hwnd, &aux_hwnds)
    })
    .await
    .map_err(|e| format!("截屏任务异常：{e}"))??;

    let payload = PetCapturePayload {
        capture_id: slot.capture_id.clone(),
        source: slot.source.as_str().to_string(),
        frontmost_app: slot.frontmost_app.clone(),
        width: slot.width,
        height: slot.height,
        captured_at: slot.captured_at,
    };

    // Secondary lock & revocation epoch check right before storing captured frame
    {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        if inner.privacy_locked || inner.revocation_epoch != start_epoch {
            slot.zeroize();
            return Ok(None);
        }
        capture::clear_capture_slot(&mut inner.capture_slot);
        inner.capture_slot = Some(slot);
        inner.has_unread_result = false;
        inner.analyzing_in_background = false;
    }

    show_panel_no_activate(app);
    let _ = app.emit(EVT_CAPTURED, &payload);
    emit_state_changed(app);
    Ok(Some(payload))
}

pub fn trigger_summon_from_hotkey(app: &AppHandle) {
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = summon_and_capture_async(&handle, true).await;
    });
}

pub fn trigger_summon_from_tray(app: &AppHandle) {
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = summon_and_capture_async(&handle, true).await;
    });
}

pub fn toggle_orb_visibility_from_menu(app: &AppHandle) {
    let next = !app.state::<DesktopPetState>().is_visible();
    let _ = set_visible_internal(app, next);
}

fn set_visible_internal(app: &AppHandle, visible: bool) -> Result<PetStateSnapshot, String> {
    let persisted = {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.visible = visible;
        inner.persisted.visible = visible;
        inner.persisted.clone()
    };
    let _ = win32_window::save_persisted_pet_state(app, &persisted);

    if visible {
        if app.get_webview_window(LABEL_ORB).is_none()
            && app.state::<sidecar::SidecarState>().bound_port().is_some()
        {
            let _ = ensure_pet_window_blocking(app, LABEL_ORB, "/desktop-pet/orb");
        }
        let _ = position_and_show_orb(app);
    } else {
        hide_panel_internal(app, false);
        if let Some(orb) = app.get_webview_window(LABEL_ORB) {
            hide_pet_window(app, &orb);
        }
    }

    refresh_tray(app);
    emit_state_changed(app);
    let hotkey_reg = app.state::<HotkeyState>().is_registered();
    Ok(app.state::<DesktopPetState>().snapshot(hotkey_reg))
}

fn revoke_desktop_capture_internal(app: &AppHandle, reason: &str, clear_all: bool) {
    let should_hide_panel = {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.revocation_epoch = inner.revocation_epoch.wrapping_add(1);
        let should_clear = clear_all
            || matches!(
                inner.capture_slot.as_ref().map(|s| s.source),
                Some(CapturedImageSource::Screen)
            );
        if should_clear {
            capture::clear_capture_slot(&mut inner.capture_slot);
            inner.analyzing_in_background = false;
            inner.has_unread_result = false;
        }
        inner.pending_consent = None;
        clear_all || should_clear
    };

    if let Some(win) = app.get_webview_window(LABEL_CONSENT) {
        hide_pet_window(app, &win);
    }
    if should_hide_panel {
        hide_panel_internal(app, false);
    }
    let _ = app.emit(EVT_CONSENT_REVOKED, serde_json::json!({ "reason": reason }));
    emit_state_changed(app);
}

// ==========================================
// Tauri Commands
// ==========================================

#[tauri::command]
pub fn pet_get_state(app: AppHandle) -> PetStateSnapshot {
    let hotkey_reg = app.state::<HotkeyState>().is_registered();
    app.state::<DesktopPetState>().snapshot(hotkey_reg)
}

#[tauri::command]
pub async fn pet_set_visible(app: AppHandle, visible: bool) -> Result<PetStateSnapshot, String> {
    let persisted = {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.visible = visible;
        inner.persisted.visible = visible;
        inner.persisted.clone()
    };
    let _ = win32_window::save_persisted_pet_state(&app, &persisted);

    if visible {
        if app.get_webview_window(LABEL_ORB).is_none()
            && app.state::<sidecar::SidecarState>().bound_port().is_some()
        {
            let _ = ensure_pet_window_async(&app, LABEL_ORB, "/desktop-pet/orb").await;
        }
        let _ = position_and_show_orb(&app);
    } else {
        hide_panel_internal(&app, false);
        if let Some(orb) = app.get_webview_window(LABEL_ORB) {
            hide_pet_window(&app, &orb);
        }
    }

    refresh_tray(&app);
    emit_state_changed(&app);
    let hotkey_reg = app.state::<HotkeyState>().is_registered();
    Ok(app.state::<DesktopPetState>().snapshot(hotkey_reg))
}

#[tauri::command]
pub async fn pet_toggle_summon(app: AppHandle) -> Result<Option<PetCapturePayload>, String> {
    let (panel_open, analyzing_bg, has_unread_result, is_thinking) = {
        let pet_state = app.state::<DesktopPetState>();
        let inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        (
            inner.panel_open,
            inner.analyzing_in_background,
            inner.has_unread_result,
            inner.orb_mood == "thinking",
        )
    };

    if panel_open {
        if is_thinking {
            {
                let pet_state = app.state::<DesktopPetState>();
                let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
                inner.analyzing_in_background = true;
            }
            let _ = app.emit(
                EVT_ORB_MOOD,
                serde_json::json!({
                    "mood": "thinking",
                    "analyzingInBackground": true,
                }),
            );
            hide_panel_internal(&app, false);
        } else {
            hide_panel_internal(&app, true);
        }
        return Ok(None);
    }
    if analyzing_bg || has_unread_result {
        let _ = ensure_pet_window_async(&app, LABEL_PANEL, "/desktop-pet/panel").await?;
        show_panel_no_activate(&app);
        return Ok(None);
    }
    summon_and_capture_async(&app, false).await
}

#[tauri::command]
pub async fn pet_summon_capture(app: AppHandle) -> Result<Option<PetCapturePayload>, String> {
    summon_and_capture_async(&app, false).await
}

#[tauri::command]
pub async fn pet_read_clipboard_image(app: AppHandle) -> Result<PetCapturePayload, String> {
    let start_epoch = {
        let pet_state = app.state::<DesktopPetState>();
        let inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        if inner.privacy_locked {
            return Err("当前处于隐私锁定状态（例如正在恢复备份），已暂停读取剪贴板".to_string());
        }
        inner.revocation_epoch
    };

    let _ = ensure_pet_window_async(&app, LABEL_PANEL, "/desktop-pet/panel").await?;
    let mut slot = tauri::async_runtime::spawn_blocking(capture::read_clipboard_image_to_slot)
        .await
        .map_err(|e| format!("读取剪贴板任务异常：{e}"))??;

    let payload = PetCapturePayload {
        capture_id: slot.capture_id.clone(),
        source: slot.source.as_str().to_string(),
        frontmost_app: None,
        width: slot.width,
        height: slot.height,
        captured_at: slot.captured_at,
    };

    {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        if inner.privacy_locked || inner.revocation_epoch != start_epoch {
            slot.zeroize();
            return Err("当前处于隐私锁定或授权已撤回，已丢弃剪贴板图像".to_string());
        }
        capture::clear_capture_slot(&mut inner.capture_slot);
        inner.capture_slot = Some(slot);
        inner.has_unread_result = false;
        inner.analyzing_in_background = false;
    }

    show_panel_no_activate(&app);
    let _ = app.emit(EVT_CAPTURED, &payload);
    emit_state_changed(&app);
    Ok(payload)
}

#[tauri::command]
pub async fn pet_take_captured_image_data_url(
    app: AppHandle,
    capture_id: String,
) -> Result<String, String> {
    let (source, start_epoch) = {
        let pet_state = app.state::<DesktopPetState>();
        let inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        if inner.privacy_locked {
            return Err("当前处于隐私锁定状态，已停止读取截图".to_string());
        }
        let slot = inner
            .capture_slot
            .as_ref()
            .ok_or_else(|| "当前没有可用的截图，请重新截屏或粘贴".to_string())?;
        if slot.capture_id != capture_id {
            return Err("截图已过期或被替换，请重新截屏".to_string());
        }
        (slot.source, inner.revocation_epoch)
    };

    // Re-verify desktop capture consent authoritatively right before handing screen capture to JS/AI
    if source == CapturedImageSource::Screen {
        let compliance = fetch_compliance_status_async(&app).await?;
        if !compliance.privacy_policy_accepted || !compliance.desktop_capture_consented {
            revoke_desktop_capture_internal(&app, "consent_revoked_before_ai", !compliance.privacy_policy_accepted);
            return Err("桌面截屏授权已撤回，截图已立即清除".to_string());
        }
    }

    let pet_state = app.state::<DesktopPetState>();
    let inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
    if inner.privacy_locked || inner.revocation_epoch != start_epoch {
        return Err("当前处于隐私锁定或授权已撤回，截图已清除".to_string());
    }
    let slot = inner
        .capture_slot
        .as_ref()
        .ok_or_else(|| "当前没有可用的截图".to_string())?;
    if slot.capture_id != capture_id {
        return Err("截图已过期或被替换".to_string());
    }
    Ok(slot.to_data_url())
}

#[tauri::command]
pub fn pet_clear_capture(app: AppHandle) {
    {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        capture::clear_capture_slot(&mut inner.capture_slot);
        inner.has_unread_result = false;
        inner.analyzing_in_background = false;
    }
    emit_state_changed(&app);
}

#[tauri::command]
pub fn pet_hide_panel(app: AppHandle) {
    hide_panel_internal(&app, true);
}

#[tauri::command]
pub fn pet_resize_panel(app: AppHandle, content_height: f64) {
    let clamped = content_height.clamp(PANEL_MIN_CONTENT_H, PANEL_MAX_CONTENT_H);
    let panel_open = {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.panel_content_height = clamped;
        inner.panel_open
    };
    if panel_open {
        if let Some(panel) = app.get_webview_window(LABEL_PANEL) {
            if let Some(rect) = anchor_panel_rect(&app, clamped) {
                move_resize_pet_window_no_activate(&app, &panel, rect, true);
            }
        }
        win32_window::update_outside_click_rects(collect_orb_panel_rects(&app));
    }
}

#[tauri::command]
pub fn pet_set_panel_focusable(app: AppHandle, focusable: bool) {
    let (main_h, aux) = collect_all_own_hwnds(&app);
    let mut own = aux;
    if let Some(m) = main_h {
        own.push(m);
    }
    {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.panel_focusable = focusable;
    }
    if let Some(panel) = app.get_webview_window(LABEL_PANEL) {
        if let Some(hwnd) = window_hwnd_isize(&panel) {
            win32_window::set_window_allow_focus(hwnd, focusable, &own);
        }
    }
}

#[tauri::command]
pub fn pet_set_orb_mood(app: AppHandle, mood: String, analyzing_in_background: bool) {
    let sanitized = if mood.trim().is_empty() {
        "idle".to_string()
    } else {
        mood.trim().to_string()
    };
    {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        let was_analyzing_bg = inner.analyzing_in_background;
        inner.orb_mood = sanitized.clone();
        inner.analyzing_in_background = analyzing_in_background;
        if analyzing_in_background {
            inner.has_unread_result = false;
        } else if was_analyzing_bg && !inner.panel_open && inner.capture_slot.is_some() {
            // Preserve finished/failed background analysis result so next click reopens it
            inner.has_unread_result = true;
        }
    }
    let _ = app.emit(
        EVT_ORB_MOOD,
        PetOrbMoodPayload {
            mood: sanitized,
            analyzing_in_background,
        },
    );
    emit_state_changed(&app);
}

#[tauri::command]
pub fn pet_begin_orb_drag(app: AppHandle) -> Result<(), String> {
    let (cx, cy) =
        win32_window::get_cursor_pos().ok_or_else(|| "无法读取指针位置".to_string())?;
    let orb = app
        .get_webview_window(LABEL_ORB)
        .ok_or_else(|| "桌宠窗口不存在".to_string())?;
    let hwnd = window_hwnd_isize(&orb).ok_or_else(|| "桌宠窗口句柄不可用".to_string())?;
    let rect = win32_window::get_window_rect(hwnd).ok_or_else(|| "无法读取桌宠窗口位置".to_string())?;

    let pet_state = app.state::<DesktopPetState>();
    let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
    inner.drag_session = Some(DragSession {
        offset_x: cx - rect.left,
        offset_y: cy - rect.top,
        orb_w: rect.width(),
        orb_h: rect.height(),
    });
    Ok(())
}

#[tauri::command]
pub fn pet_move_orb_drag(app: AppHandle, dx: Option<f64>, dy: Option<f64>) -> Result<(), String> {
    let _ = (dx, dy);
    let (cx, cy) =
        win32_window::get_cursor_pos().ok_or_else(|| "无法读取指针位置".to_string())?;
    let mon = win32_window::get_monitor_from_point(cx, cy)
        .or_else(win32_window::get_primary_monitor)
        .ok_or_else(|| "无法读取显示器信息".to_string())?;

    let (offset_x, offset_y, orig_w, orig_h, panel_open, panel_h) = {
        let pet_state = app.state::<DesktopPetState>();
        let inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        let Some(ref drag) = inner.drag_session else {
            return Ok(());
        };
        (
            drag.offset_x,
            drag.offset_y,
            drag.orb_w,
            drag.orb_h,
            inner.panel_open,
            inner.panel_content_height,
        )
    };

    let scale = mon.scale.max(0.5);
    let w = (ORB_LOGICAL_W * scale).round() as i32;
    let h = (ORB_LOGICAL_H * scale).round() as i32;
    let scaled_offset_x = if orig_w > 0 {
        ((offset_x as f64) * (w as f64) / (orig_w as f64)).round() as i32
    } else {
        offset_x
    };
    let scaled_offset_y = if orig_h > 0 {
        ((offset_y as f64) * (h as f64) / (orig_h as f64)).round() as i32
    } else {
        offset_y
    };
    let left = cx - scaled_offset_x;
    let top = cy - scaled_offset_y;
    let rect = PhysicalRect {
        left,
        top,
        right: left + w,
        bottom: top + h,
    }
    .clamp_into(mon.rc_work);

    if let Some(orb) = app.get_webview_window(LABEL_ORB) {
        move_resize_pet_window_no_activate(&app, &orb, rect, false);
    }
    if panel_open {
        if let Some(panel) = app.get_webview_window(LABEL_PANEL) {
            let p_rect = win32_window::compute_panel_rect(rect, &mon, panel_h);
            move_resize_pet_window_no_activate(&app, &panel, p_rect, false);
        }
    }
    Ok(())
}

#[tauri::command]
pub fn pet_end_orb_drag(app: AppHandle) -> Result<(), String> {
    let (had_drag, panel_open, panel_h) = {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        let had = inner.drag_session.take().is_some();
        (had, inner.panel_open, inner.panel_content_height)
    };
    if !had_drag {
        return Ok(());
    }

    let orb = app
        .get_webview_window(LABEL_ORB)
        .ok_or_else(|| "桌宠窗口不存在".to_string())?;
    let hwnd = window_hwnd_isize(&orb).ok_or_else(|| "桌宠窗口句柄不可用".to_string())?;
    let current = win32_window::get_window_rect(hwnd).ok_or_else(|| "无法读取桌宠位置".to_string())?;
    let mon = win32_window::get_monitor_from_point(current.center_x(), current.center_y())
        .or_else(win32_window::get_primary_monitor)
        .ok_or_else(|| "无法读取显示器信息".to_string())?;

    let snapped = win32_window::snap_orb_rect(current, &mon);
    move_resize_pet_window_no_activate(&app, &orb, snapped, true);

    let (rx, ry) = win32_window::compute_orb_relative_pos(snapped, &mon);
    let persisted = {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.persisted.monitor_name = Some(mon.device_name.clone());
        inner.persisted.relative_x = Some(rx);
        inner.persisted.relative_y = Some(ry);
        inner.persisted.clone()
    };
    let _ = win32_window::save_persisted_pet_state(&app, &persisted);

    if panel_open {
        if let Some(panel) = app.get_webview_window(LABEL_PANEL) {
            let p_rect = win32_window::compute_panel_rect(snapped, &mon, panel_h);
            move_resize_pet_window_no_activate(&app, &panel, p_rect, true);
        }
        win32_window::update_outside_click_rects(collect_orb_panel_rects(&app));
    }
    Ok(())
}

#[tauri::command]
pub async fn pet_open_consent_window(
    app: AppHandle,
    read_only: bool,
    pending_summon: bool,
) -> Result<(), String> {
    let reason = if read_only {
        "readonly_view".to_string()
    } else {
        "desktop_capture_required".to_string()
    };
    open_consent_window_internal(&app, read_only, pending_summon, reason).await
}

#[tauri::command]
pub fn pet_get_consent_context(app: AppHandle) -> ConsentContextPayload {
    let pet_state = app.state::<DesktopPetState>();
    let inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
    inner.pending_consent.clone().unwrap_or(ConsentContextPayload {
        read_only: true,
        pending_summon: false,
        reason: "readonly_view".to_string(),
    })
}

#[tauri::command]
pub async fn pet_finish_consent(app: AppHandle, accepted: bool) -> Result<(), String> {
    finish_consent_internal(&app, accepted).await
}

#[tauri::command]
pub fn pet_revoke_desktop_capture(
    app: AppHandle,
    clear_all: Option<bool>,
    reason: Option<String>,
) {
    let reason_str = reason
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("user_revoked");
    revoke_desktop_capture_internal(&app, reason_str, clear_all.unwrap_or(false));
}

#[tauri::command]
pub fn pet_open_main_window(app: AppHandle, handoff: Option<serde_json::Value>) {
    open_main_window_internal(&app, handoff);
}

#[tauri::command]
pub fn pet_consume_main_handoff(app: AppHandle) -> Option<serde_json::Value> {
    let pet_state = app.state::<DesktopPetState>();
    let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
    inner.pending_handoff.take()
}

#[tauri::command]
pub fn pet_broadcast_sync(app: AppHandle, kind: String, payload: Option<serde_json::Value>) {
    let msg = PetSyncPayload { kind, payload };
    for label in [LABEL_ORB, LABEL_PANEL, LABEL_CONSENT, LABEL_MAIN] {
        let _ = app.emit_to(label, EVT_SYNC, &msg);
    }
}

#[tauri::command]
pub fn pet_show_orb_context_menu(app: AppHandle) -> Result<(), String> {
    let orb = app
        .get_webview_window(LABEL_ORB)
        .ok_or_else(|| "桌宠窗口不存在".to_string())?;
    let hotkey_reg = app.state::<HotkeyState>().is_registered();
    let visible = app.state::<DesktopPetState>().is_visible();
    let ready = app.state::<sidecar::SidecarState>().bound_port().is_some();
    tray::show_orb_context_menu(&app, &orb, hotkey_reg, visible, ready)
}

#[tauri::command]
pub fn pet_set_privacy_locked(app: AppHandle, locked: bool) {
    {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.privacy_locked = locked;
        if locked {
            inner.revocation_epoch = inner.revocation_epoch.wrapping_add(1);
            capture::clear_capture_slot(&mut inner.capture_slot);
            inner.pending_consent = None;
            inner.analyzing_in_background = false;
            inner.has_unread_result = false;
        }
    }
    if locked {
        if let Some(win) = app.get_webview_window(LABEL_CONSENT) {
            hide_pet_window(&app, &win);
        }
        hide_panel_internal(&app, false);
        let _ = app.emit(
            EVT_CONSENT_REVOKED,
            serde_json::json!({ "reason": "privacy_locked" }),
        );
    }
    emit_state_changed(&app);
}

#[tauri::command]
pub fn pet_set_outside_dismiss(app: AppHandle, enabled: bool) {
    {
        let pet_state = app.state::<DesktopPetState>();
        let mut inner = pet_state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.outside_dismiss_enabled = enabled;
    }
    sync_outside_click_hook(&app);
}
