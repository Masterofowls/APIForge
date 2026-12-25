//! Checks GitHub for a newer release and installs it.

use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::utils::platform::bundle_type;
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::backend::Backend;

const RELEASES_URL: &str = "https://github.com/Masterofowls/APIForge/releases/latest";

#[derive(Default)]
pub struct PendingUpdate(Mutex<Option<Update>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    current_version: String,
    new_version: Option<String>,
    /// The portable version has no installer, so it is replaced by hand.
    can_install: bool,
}

#[tauri::command]
pub async fn check_update(
    app: AppHandle,
    backend: State<'_, Arc<Backend>>,
    pending: State<'_, PendingUpdate>,
) -> Result<UpdateStatus, String> {
    let backend = Arc::clone(&backend);
    let update = app
        .updater_builder()
        // On Windows the process ends without the usual exit event, and the installer cannot
        // replace the files of a backend that is still running.
        .on_before_exit(move || backend.stop())
        .build()
        .map_err(|error| error.to_string())?
        .check()
        .await
        .map_err(|error| error.to_string())?;
    let status = UpdateStatus {
        current_version: app.package_info().version.to_string(),
        new_version: update.as_ref().map(|update| update.version.clone()),
        can_install: bundle_type().is_some(),
    };
    *pending.0.lock().unwrap() = update;
    Ok(status)
}

/// Reports the progress in percent. On success the application restarts.
#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
    on_progress: Channel<u8>,
) -> Result<(), String> {
    if bundle_type().is_none() {
        return Err("the portable version cannot be updated in place".into());
    }
    let update = pending
        .0
        .lock()
        .unwrap()
        .clone()
        .ok_or("no update was found")?;
    let mut received = 0;
    let mut reported = 0;
    update
        .download_and_install(
            |chunk, total| {
                received += chunk as u64;
                let percent = percent(received, total);
                if percent > reported {
                    reported = percent;
                    let _ = on_progress.send(percent);
                }
            },
            || {},
        )
        .await
        .map_err(|error| error.to_string())?;
    app.request_restart();
    Ok(())
}

#[tauri::command]
pub fn open_release_page(app: AppHandle) -> Result<(), String> {
    app.opener()
        .open_url(RELEASES_URL, None::<&str>)
        .map_err(|error| error.to_string())
}

fn percent(received: u64, total: Option<u64>) -> u8 {
    match total {
        Some(total) if total > 0 => (received.saturating_mul(100) / total).min(100) as u8,
        _ => 0,
    }
}

#[cfg(test)]
mod tests {
    use super::percent;

    #[test]
    fn progress_stays_between_0_and_100() {
        assert_eq!(percent(0, Some(200)), 0);
        assert_eq!(percent(50, Some(200)), 25);
        assert_eq!(percent(300, Some(200)), 100);
        assert_eq!(percent(300, Some(0)), 0);
        assert_eq!(percent(300, None), 0);
    }
}
