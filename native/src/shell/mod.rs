//! Everything a desktop program does around its screens. Screens use the
//! functions of this module and never touch the platform code directly.

#[cfg(windows)]
mod associations;
mod autostart;
mod instance;
mod logging;
pub mod paths;
pub mod previous;
pub mod settings;
mod taskbar;
#[cfg(any(windows, target_os = "macos"))]
mod tray;
pub mod updates;
mod window;

pub use taskbar::show_progress;
pub use window::has_backdrop;

use std::path::{Path, PathBuf};

use anyhow::Result;
use futures::StreamExt as _;
use futures::channel::mpsc::{UnboundedSender, unbounded};
use gpui_kit::component::{Theme, ThemeMode};
use gpui_kit::{
    AnyWindowHandle, App, AppContext as _, Entity, EventEmitter, Global, PathPromptOptions,
    QuitMode, SharedString, SystemNotification, Task, Window,
};

use crate::backend::{self, Backend};
use crate::config::Config;
use instance::Instance;
use paths::Paths;
use settings::{Settings, SettingsFile, ThemeChoice};

/// Passed by the system at sign-in: the app starts in the tray.
const HIDDEN: &str = "--hidden";

/// Requests that come from outside the window.
#[derive(Debug)]
enum Signal {
    Show,
    #[cfg_attr(not(any(windows, target_os = "macos")), expect(dead_code))]
    Toggle,
    #[cfg_attr(not(any(windows, target_os = "macos")), expect(dead_code))]
    Quit,
    Open(Vec<PathBuf>),
}

pub struct Shell {
    config: Config,
    paths: Paths,
    settings: SettingsFile,
    window: Option<AnyWindowHandle>,
    files: Entity<Files>,
    #[cfg(any(windows, target_os = "macos"))]
    tray: Option<tray::Tray>,
    #[cfg(any(windows, target_os = "macos"))]
    _hotkey: Option<tray::Hotkey>,
}

impl Global for Shell {}

/// The files the user has opened: from Explorer, by dropping, or in the dialog.
#[derive(Default)]
pub struct Files {
    pub last: Vec<PathBuf>,
}

pub struct FilesOpened(pub Vec<PathBuf>);

impl EventEmitter<FilesOpened> for Files {}

pub fn run() -> Result<()> {
    let config = Config::load()?;
    let updated = updates::handle_installer(&config);
    let paths = Paths::new(&config.app.id)?;
    let hidden = std::env::args().any(|argument| argument == HIDDEN);
    let files = files_from(std::env::args_os().skip(1).map(PathBuf::from));

    let Some(instance) = Instance::acquire(&paths.root, &files)? else {
        return Ok(());
    };
    logging::init(&paths);
    // After an update that failed, starting it again would never end.
    if !updated && updates::install_pending(&config) {
        return Ok(());
    }

    gpui_kit::application()
        .with_assets(gpui_kit::assets::AllAssets)
        .with_quit_mode(QuitMode::Explicit)
        .run(move |cx| {
            gpui_kit::init(cx);
            let (signals, mut received) = unbounded();
            start(config, paths, &signals, cx);
            instance.listen({
                let signals = signals.clone();
                move |files| {
                    let _ = signals.unbounded_send(Signal::Open(files));
                }
            });
            open_files(files, cx);
            let show = !hidden || !has_tray(cx);
            window::open(show, cx);
            cx.spawn(async move |cx| {
                while let Some(signal) = received.next().await {
                    cx.update(|cx| handle(signal, cx));
                }
            })
            .detach();
        });
    Ok(())
}

fn start(config: Config, paths: Paths, signals: &UnboundedSender<Signal>, cx: &mut App) {
    cx.set_app_identity(&config.app.id, &config.app.name);
    let settings = SettingsFile::load(&paths.settings());
    set_language(settings.get());
    #[cfg(any(windows, target_os = "macos"))]
    let (tray, hotkey) = (
        log_error("tray", tray::Tray::new(&config.app.name, signals)),
        log_error("hotkey", tray::Hotkey::new(&config.app.hotkey, signals)),
    );
    install(
        Shell {
            config: config.clone(),
            paths: paths.clone(),
            settings,
            window: None,
            files: cx.new(|_| Files::default()),
            #[cfg(any(windows, target_os = "macos"))]
            tray,
            #[cfg(any(windows, target_os = "macos"))]
            _hotkey: hotkey,
        },
        cx,
    );
    updates::init(&config, cx);
    backend::init(config.backend, paths.clone(), cx);
    crate::store::init(paths.session(), cx);
    crate::ui::theme::init(cx);
    crate::ui::bind_keys(cx);
    apply_theme(None, cx);

    let signals = signals.clone();
    cx.on_system_notification_response(move |_, _| {
        let _ = signals.unbounded_send(Signal::Show);
    });
    cx.on_app_quit(|cx| {
        crate::store::Store::global(cx).update(cx, |store, _| store.save_now());
        Backend::global(cx).update(cx, |backend, _| backend.stop());
        async {}
    })
    .detach();
}

fn install(shell: Shell, cx: &mut App) {
    cx.set_global(shell);
}

#[cfg(any(windows, target_os = "macos"))]
fn log_error<T>(part: &str, result: Result<Option<T>>) -> Option<T> {
    result.unwrap_or_else(|error| {
        log::warn!("{part} is not available: {error:#}");
        None
    })
}

fn handle(signal: Signal, cx: &mut App) {
    match signal {
        Signal::Show => window::show(cx),
        Signal::Toggle => window::toggle(cx),
        Signal::Quit => quit(cx),
        Signal::Open(files) => {
            window::show(cx);
            open_files(files_from(files), cx);
        }
    }
}

fn shell(cx: &App) -> &Shell {
    cx.global::<Shell>()
}

pub fn app_name(cx: &App) -> SharedString {
    shell(cx).config.app.name.clone().into()
}

pub fn backend_log(cx: &App) -> PathBuf {
    shell(cx).paths.backend_log()
}

pub fn quit(cx: &mut App) {
    window::remember_placement(cx);
    cx.quit();
}

pub fn has_tray(cx: &App) -> bool {
    #[cfg(any(windows, target_os = "macos"))]
    return shell(cx).tray.is_some();
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = cx;
        false
    }
}

// Settings

pub fn settings(cx: &App) -> &Settings {
    shell(cx).settings.get()
}

/// Saves the change and applies it at once.
pub fn change_settings(
    window: &mut Window,
    cx: &mut App,
    change: impl FnOnce(&mut Settings),
) -> std::io::Result<()> {
    let mut settings = settings(cx).clone();
    change(&mut settings);
    cx.global_mut::<Shell>().settings.set(settings)?;
    set_language(self::settings(cx));
    #[cfg(any(windows, target_os = "macos"))]
    if let Some(tray) = &shell(cx).tray {
        tray.translate();
    }
    apply_theme(Some(window), cx);
    cx.refresh_windows();
    Ok(())
}

fn set_language(settings: &Settings) {
    rust_i18n::set_locale(settings.language.code());
}

/// Also runs when the system switches between light and dark.
pub(crate) fn apply_theme(mut window: Option<&mut Window>, cx: &mut App) {
    match settings(cx).theme {
        ThemeChoice::System => Theme::sync_system_appearance(window.as_deref_mut(), cx),
        ThemeChoice::Light => Theme::change(ThemeMode::Light, None, cx),
        ThemeChoice::Dark => Theme::change(ThemeMode::Dark, None, cx),
    }
    if let Some(window) = window {
        window::match_frame(window, cx);
    }
}

pub fn autostart_enabled(cx: &App) -> bool {
    autostart::is_enabled(&shell(cx).config.app)
}

pub fn set_autostart(enabled: bool, cx: &App) -> Result<()> {
    autostart::set(&shell(cx).config.app, enabled)
}

// Files

pub fn files(cx: &App) -> Entity<Files> {
    shell(cx).files.clone()
}

pub fn open_files(files: Vec<PathBuf>, cx: &mut App) {
    if files.is_empty() {
        return;
    }
    shell(cx).files.clone().update(cx, |state, cx| {
        state.last.clone_from(&files);
        cx.emit(FilesOpened(files));
        cx.notify();
    });
}

/// The system "Open" dialog. The chosen files arrive as [`FilesOpened`].
pub fn choose_files(cx: &mut App) {
    let chosen = cx.prompt_for_paths(PathPromptOptions {
        files: true,
        directories: false,
        multiple: true,
        prompt: None,
    });
    cx.spawn(async move |cx| match chosen.await {
        Ok(Ok(Some(files))) => cx.update(|cx| open_files(files, cx)),
        Ok(Err(error)) => log::error!("open dialog: {error:#}"),
        _ => {}
    })
    .detach();
}

/// The system "Open" dialog for one file. `None` when the user cancels.
pub fn choose_file(cx: &mut App) -> Task<Option<PathBuf>> {
    let chosen = cx.prompt_for_paths(PathPromptOptions {
        files: true,
        directories: false,
        multiple: false,
        prompt: None,
    });
    cx.background_spawn(async move { chosen.await.ok()?.ok()??.into_iter().next() })
}

/// The system "Save as" dialog. Resolves to `None` when the user cancels.
pub fn choose_save_path(name: &str, cx: &mut App) -> Task<Option<PathBuf>> {
    let folder = directories::UserDirs::new()
        .and_then(|dirs| dirs.document_dir().map(Path::to_path_buf))
        .unwrap_or_default();
    let chosen = cx.prompt_for_new_path(&folder, Some(name));
    cx.background_spawn(async move { chosen.await.ok()?.ok()? })
}

fn files_from(arguments: impl IntoIterator<Item = PathBuf>) -> Vec<PathBuf> {
    arguments
        .into_iter()
        .filter(|path| path.is_file())
        .filter_map(|path| std::path::absolute(path).ok())
        .collect()
}

// Notifications

/// A system notification. The same `tag` replaces the previous one.
pub fn notify(
    tag: impl Into<SharedString>,
    title: impl Into<SharedString>,
    body: impl Into<SharedString>,
    cx: &App,
) {
    cx.show_system_notification(SystemNotification {
        tag: tag.into(),
        title: title.into(),
        body: body.into(),
        actions: Vec::new(),
    });
}

#[cfg(test)]
pub(crate) fn init_for_tests(folder: &Path, backend_url: &str, cx: &mut App) {
    use crate::config::Mode;

    let mut config = Config::load().unwrap();
    config.backend.mode = if backend_url.is_empty() {
        Mode::None
    } else {
        Mode::Remote
    };
    config.backend.url = backend_url.into();
    let paths = Paths::at(folder.into()).unwrap();
    gpui_kit::init(cx);
    install(
        Shell {
            config: config.clone(),
            settings: SettingsFile::load(&paths.settings()),
            paths: paths.clone(),
            window: None,
            files: cx.new(|_| Files::default()),
            #[cfg(any(windows, target_os = "macos"))]
            tray: None,
            #[cfg(any(windows, target_os = "macos"))]
            _hotkey: None,
        },
        cx,
    );
    updates::init(&config, cx);
    backend::init(config.backend, paths.clone(), cx);
    crate::store::init(paths.session(), cx);
    crate::ui::theme::init(cx);
    crate::ui::bind_keys(cx);
}
