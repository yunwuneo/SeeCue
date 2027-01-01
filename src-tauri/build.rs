fn main() {
    let target_os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    if target_os == "android" {
        tauri_build::build();
        return;
    }

    let desktop_commands: &[&str] = &[
        "desktop_open_data_dir",
        "desktop_restart_app",
        "desktop_retry_sidecar",
        "desktop_get_boot_status",
        "desktop_set_appearance",
        "pet_get_state",
        "pet_set_visible",
        "pet_toggle_summon",
        "pet_summon_capture",
        "pet_read_clipboard_image",
        "pet_take_captured_image_data_url",
        "pet_clear_capture",
        "pet_hide_panel",
        "pet_resize_panel",
        "pet_set_panel_focusable",
        "pet_set_orb_mood",
        "pet_begin_orb_drag",
        "pet_move_orb_drag",
        "pet_end_orb_drag",
        "pet_open_consent_window",
        "pet_get_consent_context",
        "pet_finish_consent",
        "pet_revoke_desktop_capture",
        "pet_open_main_window",
        "pet_consume_main_handoff",
        "pet_broadcast_sync",
        "pet_show_orb_context_menu",
        "pet_set_privacy_locked",
        "pet_set_outside_dismiss",
    ];

    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(desktop_commands)),
    )
    .expect("failed to run tauri-build");
}
