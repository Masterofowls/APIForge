//! A title and a text. Buttons and answers are not offered on macOS.

use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt as _;

use super::Notification;

pub fn show(app: &AppHandle, notification: &Notification) -> tauri_plugin_notification::Result<()> {
    app.notification()
        .builder()
        .title(&notification.title)
        .body(&notification.body)
        .show()
}
