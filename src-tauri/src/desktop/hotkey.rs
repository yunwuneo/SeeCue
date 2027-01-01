use std::sync::Mutex;
use std::thread::JoinHandle;
use tauri::AppHandle;

pub const HOTKEY_LABEL: &str = "Alt+Shift+C";

#[cfg(target_os = "windows")]
const HOTKEY_ID: i32 = 0x51C0;

struct HotkeyInner {
    registered: bool,
    thread_id: u32,
    join_handle: Option<JoinHandle<()>>,
}

impl Default for HotkeyInner {
    fn default() -> Self {
        Self {
            registered: false,
            thread_id: 0,
            join_handle: None,
        }
    }
}

#[derive(Default)]
pub struct HotkeyState {
    inner: Mutex<HotkeyInner>,
}

impl HotkeyState {
    pub fn is_registered(&self) -> bool {
        self.inner
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .registered
    }
}

#[cfg(target_os = "windows")]
pub fn start_hotkey_listener(app: &AppHandle, state: &HotkeyState) -> bool {
    use std::sync::mpsc;
    use windows_sys::Win32::System::Threading::GetCurrentThreadId;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        RegisterHotKey, UnregisterHotKey, MOD_ALT, MOD_NOREPEAT, MOD_SHIFT, VK_C,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetMessageW, PeekMessageW, MSG, PM_NOREMOVE, WM_HOTKEY, WM_USER,
    };

    let (tx, rx) = mpsc::sync_channel::<(bool, u32)>(1);
    let app_handle = app.clone();

    let handle = std::thread::Builder::new()
        .name("seecue-hotkey".to_string())
        .spawn(move || unsafe {
            let tid = GetCurrentThreadId();
            let modifiers = MOD_ALT | MOD_SHIFT | MOD_NOREPEAT;
            let ok = RegisterHotKey(std::ptr::null_mut(), HOTKEY_ID, modifiers, VK_C as u32) != 0;
            if !ok {
                eprintln!("[seecue-hotkey] Failed to register {HOTKEY_LABEL} (may be occupied by another app)");
                let _ = tx.send((false, tid));
                return;
            }
            // Ensure thread message queue exists before handing tid to caller
            let mut init_msg: MSG = std::mem::zeroed();
            PeekMessageW(&mut init_msg, std::ptr::null_mut(), WM_USER, WM_USER, PM_NOREMOVE);
            let _ = tx.send((true, tid));

            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                if msg.message == WM_HOTKEY && msg.wParam as i32 == HOTKEY_ID {
                    let trigger_handle = app_handle.clone();
                    std::thread::spawn(move || {
                        crate::desktop::pet::trigger_summon_from_hotkey(&trigger_handle);
                    });
                }
            }

            UnregisterHotKey(std::ptr::null_mut(), HOTKEY_ID);
        });

    let join_handle = match handle {
        Ok(h) => h,
        Err(err) => {
            eprintln!("[seecue-hotkey] Failed to spawn hotkey thread: {err}");
            return false;
        }
    };

    let (registered, thread_id) = rx.recv().unwrap_or((false, 0));
    let mut inner = state.inner.lock().unwrap_or_else(|p| p.into_inner());
    inner.registered = registered;
    inner.thread_id = if registered { thread_id } else { 0 };
    inner.join_handle = Some(join_handle);
    registered
}

#[cfg(not(target_os = "windows"))]
pub fn start_hotkey_listener(_app: &AppHandle, _state: &HotkeyState) -> bool {
    false
}

#[cfg(target_os = "windows")]
pub fn stop_hotkey_listener(state: &HotkeyState) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{PostThreadMessageW, WM_QUIT};

    let (tid, handle) = {
        let mut inner = state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.registered = false;
        (inner.thread_id, inner.join_handle.take())
    };
    if tid != 0 {
        for _ in 0..20 {
            let posted = unsafe { PostThreadMessageW(tid, WM_QUIT, 0, 0) != 0 };
            if posted {
                break;
            }
            if handle.as_ref().map(|h| h.is_finished()).unwrap_or(true) {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
    }
    if let Some(h) = handle {
        let _ = h.join();
    }
}

#[cfg(not(target_os = "windows"))]
pub fn stop_hotkey_listener(_state: &HotkeyState) {}
