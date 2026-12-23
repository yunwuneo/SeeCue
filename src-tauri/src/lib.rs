#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod desktop;
#[cfg(any(target_os = "android", target_os = "ios"))]
mod mobile;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default().plugin(tauri_plugin_opener::init());

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let app = desktop::configure_builder(builder)
        .build(tauri::generate_context!())
        .expect("error while building NewMeet desktop application");

    #[cfg(any(target_os = "android", target_os = "ios"))]
    let app = mobile::configure_builder(builder)
        .build(tauri::generate_context!())
        .expect("error while building NewMeet mobile application");

    app.run(|_app_handle, _event| {
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        desktop::handle_run_event(_app_handle, &_event);
    });
}
