//! Installing and updating with Velopack. The installer comes from
//! `./dev.ps1 installer`, the address of the releases is in `app.toml`.

use std::sync::mpsc;
use std::thread;
use std::time::Duration;

use futures::StreamExt as _;
use futures::channel::mpsc::{UnboundedSender, unbounded};
use gpui_kit::{App, AppContext as _, Context, Entity, Global, Task};
use velopack::sources::AutoSource;
use velopack::{UpdateCheck, UpdateManager, VelopackApp, VelopackAsset};

use crate::config::Config;

const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);

#[derive(Clone, Debug, PartialEq)]
pub enum UpdateStatus {
    /// Started without the installer, or `updates.source` is empty.
    Unavailable,
    Idle,
    Checking,
    /// Percent.
    Downloading(u8),
    UpToDate,
    /// Downloaded. Installs on [`Updates::install`] or at the next start.
    Ready(String),
    Failed(String),
}

#[derive(Debug)]
enum Message {
    Downloading(u8),
    Finished(Result<Option<VelopackAsset>, String>),
}

pub struct Updates {
    manager: Option<UpdateManager>,
    status: UpdateStatus,
    asset: Option<VelopackAsset>,
    work: Task<()>,
    _schedule: Task<()>,
}

struct GlobalUpdates(Entity<Updates>);

impl Global for GlobalUpdates {}

/// Must run before anything else: the installer starts the program with special
/// arguments, and then this call ends the process. Returns whether Velopack has
/// just restarted the program after an update.
pub fn handle_installer(config: &Config) -> bool {
    let mut restarted = false;
    let velopack = VelopackApp::build()
        // A second start must not replace the files of the running copy.
        .set_auto_apply_on_startup(false)
        // The same id as for notifications.
        .set_app_user_model_id(&config.app.id)
        .on_restarted(|_| restarted = true);
    #[cfg(windows)]
    let velopack = velopack
        .on_after_install_fast_callback(|_| super::associations::add())
        .on_after_update_fast_callback(|_| super::associations::add())
        .on_before_uninstall_fast_callback(|_| {
            super::associations::remove();
            if super::autostart::is_enabled(&config.app) {
                let _ = super::autostart::set(&config.app, false);
            }
        });
    let mut velopack = velopack;
    velopack.run();
    drop(velopack);
    restarted
}

fn manager(config: &Config) -> Option<UpdateManager> {
    let source = &config.updates.source;
    if source.is_empty() {
        return None;
    }
    UpdateManager::new(AutoSource::new(source), None, None)
        .inspect_err(|error| log::info!("updates are off: {error}"))
        .ok()
}

/// Installs an update that was downloaded earlier. `true` means that the program
/// must end now, the updater starts it again.
pub fn install_pending(config: &Config) -> bool {
    let Some(manager) = manager(config) else {
        return false;
    };
    let Some(asset) = manager.get_update_pending_restart() else {
        return false;
    };
    let arguments: Vec<_> = std::env::args_os().skip(1).collect();
    match manager.wait_exit_then_apply_updates(&asset, false, true, arguments) {
        Ok(()) => true,
        Err(error) => {
            log::error!("the downloaded update is not installed: {error}");
            false
        }
    }
}

pub fn init(config: &Config, cx: &mut App) {
    let manager = manager(config);
    let updates = cx.new(|cx| Updates::new(manager, cx));
    cx.set_global(GlobalUpdates(updates));
}

impl Updates {
    pub fn global(cx: &App) -> Entity<Self> {
        cx.global::<GlobalUpdates>().0.clone()
    }

    fn new(manager: Option<UpdateManager>, cx: &mut Context<Self>) -> Self {
        let schedule = if manager.is_some() {
            cx.spawn(async move |this, cx| {
                loop {
                    let alive = this.update(cx, |this, cx| {
                        if super::settings(cx).check_updates {
                            this.check(cx);
                        }
                    });
                    if alive.is_err() {
                        return;
                    }
                    cx.background_executor().timer(CHECK_EVERY).await;
                }
            })
        } else {
            Task::ready(())
        };
        Self {
            status: if manager.is_some() {
                UpdateStatus::Idle
            } else {
                UpdateStatus::Unavailable
            },
            manager,
            asset: None,
            work: Task::ready(()),
            _schedule: schedule,
        }
    }

    pub fn status(&self) -> &UpdateStatus {
        &self.status
    }

    /// Looks for a newer version and downloads it in the background.
    pub fn check(&mut self, cx: &mut Context<Self>) {
        let busy = matches!(
            self.status,
            UpdateStatus::Checking | UpdateStatus::Downloading(_) | UpdateStatus::Ready(_)
        );
        let Some(manager) = self.manager.clone().filter(|_| !busy) else {
            return;
        };
        self.status = UpdateStatus::Checking;
        cx.notify();
        let (sender, mut messages) = unbounded();
        thread::spawn(move || {
            let result = download_newer(&manager, &sender).map_err(|error| error.to_string());
            let _ = sender.unbounded_send(Message::Finished(result));
        });
        self.work = cx.spawn(async move |this, cx| {
            while let Some(message) = messages.next().await {
                let _ = this.update(cx, |this, cx| this.receive(message, cx));
            }
        });
    }

    fn receive(&mut self, message: Message, cx: &mut Context<Self>) {
        self.status = match message {
            Message::Downloading(percent) => UpdateStatus::Downloading(percent),
            Message::Finished(Ok(None)) => UpdateStatus::UpToDate,
            Message::Finished(Ok(Some(asset))) => {
                let version = asset.Version.clone();
                self.asset = Some(asset);
                UpdateStatus::Ready(version)
            }
            Message::Finished(Err(reason)) => {
                log::warn!("update check: {reason}");
                UpdateStatus::Failed(reason)
            }
        };
        cx.notify();
    }

    /// Ends the program, replaces its files, and starts the new version.
    pub fn install(&mut self, cx: &mut Context<Self>) {
        let (Some(manager), Some(asset)) = (&self.manager, &self.asset) else {
            return;
        };
        // The updater waits for this process, so the backend stops as usual.
        match manager.wait_exit_then_apply_updates(asset, false, true, [""; 0]) {
            Ok(()) => cx.defer(super::quit),
            Err(error) => {
                self.status = UpdateStatus::Failed(error.to_string());
                cx.notify();
            }
        }
    }
}

fn download_newer(
    manager: &UpdateManager,
    messages: &UnboundedSender<Message>,
) -> Result<Option<VelopackAsset>, velopack::Error> {
    let UpdateCheck::UpdateAvailable(update) = manager.check_for_updates()? else {
        return Ok(None);
    };
    let _ = messages.unbounded_send(Message::Downloading(0));
    let (sender, percents) = mpsc::channel::<i16>();
    thread::scope(|scope| {
        scope.spawn(move || {
            for percent in percents {
                let percent = percent.clamp(0, 100) as u8;
                let _ = messages.unbounded_send(Message::Downloading(percent));
            }
        });
        manager.download_updates(&update, Some(sender))
    })?;
    Ok(Some(update.TargetFullRelease))
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::Path;

    use gpui_kit::TestAppContext;
    use serde_json::json;
    use velopack::locator::VelopackLocatorConfig;

    use super::*;
    use crate::testing::TempDir;

    const PACKAGE: &[u8] = b"package";
    // sha256sum of PACKAGE
    const SHA256: &str = "bc4a71180870f7945155fbb02f4b0a2e3faa2a62d6d31b7039013055ed19869a";

    /// An installed version 1.0.0 and a folder with releases.
    fn installed(root: &Path, latest: &str, sha256: &str) -> UpdateManager {
        let current = root.join("current");
        let releases = root.join("releases");
        fs::create_dir_all(&current).unwrap();
        fs::create_dir_all(&releases).unwrap();
        fs::write(root.join("Update.exe"), "").unwrap();
        fs::write(
            current.join("sq.version"),
            "<package><metadata><id>app</id><version>1.0.0</version>\
             <channel>win</channel><mainExe>app.exe</mainExe></metadata></package>",
        )
        .unwrap();
        let name = format!("app-{latest}-full.nupkg");
        fs::write(releases.join(&name), PACKAGE).unwrap();
        let feed = json!({"Assets": [{
            "PackageId": "app", "Version": latest, "Type": "Full", "FileName": name,
            "SHA1": "", "SHA256": sha256, "Size": PACKAGE.len(),
        }]});
        fs::write(releases.join("releases.win.json"), feed.to_string()).unwrap();
        let locator = VelopackLocatorConfig {
            RootAppDir: root.into(),
            UpdateExePath: root.join("Update.exe"),
            PackagesDir: root.join("packages"),
            ManifestPath: current.join("sq.version"),
            CurrentBinaryDir: current,
            IsPortable: true,
        };
        let source = AutoSource::new(releases.to_str().unwrap());
        UpdateManager::new(source, None, Some(locator)).unwrap()
    }

    fn finish(cx: &mut TestAppContext, manager: Option<UpdateManager>) -> UpdateStatus {
        cx.executor().allow_parking();
        let folder = TempDir::new();
        cx.update(|cx| crate::shell::init_for_tests(folder.path(), "", cx));
        let updates = cx.new(|cx| Updates::new(manager, cx));
        for _ in 0..500 {
            cx.run_until_parked();
            let status = updates.read_with(cx, |updates, _| updates.status().clone());
            if !matches!(
                status,
                UpdateStatus::Checking | UpdateStatus::Downloading(_)
            ) {
                return status;
            }
            thread::sleep(Duration::from_millis(10));
        }
        panic!("the check did not finish");
    }

    #[gpui_kit::test]
    fn a_newer_version_is_downloaded(cx: &mut TestAppContext) {
        let root = TempDir::new();
        let manager = installed(root.path(), "1.1.0", SHA256);
        assert_eq!(
            finish(cx, Some(manager)),
            UpdateStatus::Ready("1.1.0".into())
        );
        assert!(root.path().join("packages/app-1.1.0-full.nupkg").is_file());
    }

    #[gpui_kit::test]
    fn the_same_version_is_not_downloaded(cx: &mut TestAppContext) {
        let root = TempDir::new();
        let manager = installed(root.path(), "1.0.0", SHA256);
        assert_eq!(finish(cx, Some(manager)), UpdateStatus::UpToDate);
    }

    #[gpui_kit::test]
    fn a_damaged_package_is_refused(cx: &mut TestAppContext) {
        let root = TempDir::new();
        let manager = installed(root.path(), "1.1.0", &"0".repeat(64));
        assert!(matches!(finish(cx, Some(manager)), UpdateStatus::Failed(_)));
        assert!(!root.path().join("packages/app-1.1.0-full.nupkg").exists());
    }

    #[gpui_kit::test]
    fn without_the_installer_updates_are_unavailable(cx: &mut TestAppContext) {
        assert_eq!(finish(cx, None), UpdateStatus::Unavailable);
    }
}
