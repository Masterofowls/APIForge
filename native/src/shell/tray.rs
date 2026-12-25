//! The tray icon and the global hotkey.

use std::sync::Arc;

use anyhow::{Context as _, Result};
use futures::channel::mpsc::UnboundedSender;
use global_hotkey::hotkey::HotKey;
use global_hotkey::{GlobalHotKeyEvent, GlobalHotKeyManager, HotKeyState};
use rust_i18n::t;
use tray_icon::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tray_icon::{Icon, MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};

use super::Signal;

const ICON: &[u8] = include_bytes!("../../assets/tray.png");
const OPEN: &str = "open";
const QUIT: &str = "quit";

pub struct Tray {
    _icon: TrayIcon,
    open: MenuItem,
    quit: MenuItem,
}

impl Tray {
    pub fn new(name: &str, signals: &UnboundedSender<Signal>) -> Result<Option<Self>> {
        let open = MenuItem::with_id(OPEN, t!("tray.open"), true, None);
        let quit = MenuItem::with_id(QUIT, t!("tray.quit"), true, None);
        let menu = Menu::with_items(&[&open, &PredefinedMenuItem::separator(), &quit])?;
        let image = image::load_from_memory(ICON)?.into_rgba8();
        let (width, height) = image.dimensions();
        let icon = TrayIconBuilder::new()
            .with_tooltip(name)
            .with_icon(Icon::from_rgba(image.into_raw(), width, height)?)
            .with_menu(Box::new(menu))
            .with_menu_on_left_click(false)
            .build()?;

        let sender = signals.clone();
        TrayIconEvent::set_event_handler(Some(move |event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let _ = sender.unbounded_send(Signal::Show);
            }
        }));
        let sender = signals.clone();
        MenuEvent::set_event_handler(Some(Arc::new(move |event: MenuEvent| {
            let signal = match event.id.as_ref() {
                OPEN => Signal::Show,
                QUIT => Signal::Quit,
                _ => return,
            };
            let _ = sender.unbounded_send(signal);
        })));
        Ok(Some(Self {
            _icon: icon,
            open,
            quit,
        }))
    }

    pub fn translate(&self) {
        self.open.set_text(t!("tray.open"));
        self.quit.set_text(t!("tray.quit"));
    }
}

pub struct Hotkey {
    _manager: GlobalHotKeyManager,
}

impl Hotkey {
    /// `None` when the hotkey is turned off in `app.toml`.
    pub fn new(keys: &str, signals: &UnboundedSender<Signal>) -> Result<Option<Self>> {
        if keys.is_empty() {
            return Ok(None);
        }
        let hotkey: HotKey = keys
            .parse()
            .with_context(|| format!("app.hotkey {keys:?} is not a key combination"))?;
        let manager = GlobalHotKeyManager::new()?;
        manager
            .register(hotkey)
            .with_context(|| format!("{keys} is taken by another program"))?;
        let sender = signals.clone();
        GlobalHotKeyEvent::set_event_handler(Some(move |event: GlobalHotKeyEvent| {
            if event.state() == HotKeyState::Pressed {
                let _ = sender.unbounded_send(Signal::Toggle);
            }
        }));
        Ok(Some(Self { _manager: manager }))
    }
}
