const COMMANDS: &[&str] = &[
    "resolve_url",
    "fetch_media_image",
    "get_status",
    "start_session",
    "open_visible",
    "hide_visible",
    "trigger_capture",
    "get_cookies",
    "stop_session",
    "clear_session",
    "save_backup_file",
    "set_appearance",
    "sync_native_chrome",
    "register_listener",
    "remove_listener",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .ios_path("ios")
        .build();
}
