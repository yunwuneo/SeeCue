#[cfg(not(target_os = "android"))]
mod desktop;
#[cfg(target_os = "android")]
mod mobile;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default().plugin(tauri_plugin_opener::init());

    #[cfg(not(target_os = "android"))]
    let app = desktop::configure_builder(builder)
        .build(tauri::generate_context!())
        .expect("error while building NewMeet desktop application");

    #[cfg(target_os = "android")]
    let app = mobile::configure_builder(builder)
        .build(tauri::generate_context!())
        .expect("error while building NewMeet mobile application");

    app.run(|_app_handle, _event| {
        #[cfg(not(target_os = "android"))]
        desktop::handle_run_event(_app_handle, &_event);
    });
}
