#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod backend;
mod updates;

use std::sync::Arc;

use backend::{Backend, BackendConfig};
use tauri::{Manager, RunEvent, State};
use updates::PendingUpdate;

#[tauri::command]
async fn backend_config(backend: State<'_, Arc<Backend>>) -> Result<BackendConfig, String> {
    let backend = Arc::clone(&backend);
    tauri::async_runtime::spawn_blocking(move || backend.wait_for_config())
        .await
        .map_err(|error| error.to_string())?
}

fn main() {
    let app = tauri::Builder::default()
        // Two copies of the backend must not share one database.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .manage(Arc::new(Backend::default()))
        .manage(PendingUpdate::default())
        .invoke_handler(tauri::generate_handler![
            backend_config,
            updates::check_update,
            updates::install_update,
            updates::open_release_page
        ])
        .setup(|app| {
            let backend = Arc::clone(&app.state::<Arc<Backend>>());
            let resources = app.path().resource_dir()?;
            let data = app.path().app_data_dir()?;
            backend.start(&resources, &data);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to create the application");

    app.run(|app, event| {
        if let RunEvent::Exit = event {
            app.state::<Arc<Backend>>().stop();
        }
    });
}
