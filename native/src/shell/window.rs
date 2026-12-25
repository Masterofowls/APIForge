//! The main window: opening, hiding to the tray, and the saved placement.

use gpui_kit::component::{ActiveTheme as _, TitleBar};
use gpui_kit::{
    App, AppContext as _, Bounds, Window, WindowBackgroundAppearance, WindowBounds, WindowOptions,
    point, px, size,
};

use super::Shell;
use super::settings::Placement;
use crate::ui::Workspace;

pub fn open(show: bool, cx: &mut App) {
    let app = &super::shell(cx).config.app;
    let [width, height] = app.window.map(|side| px(side.into()));
    let [min_width, min_height] = app.min_window.map(|side| px(side.into()));
    let bounds = super::settings(cx)
        .window
        .and_then(|placement| restore(placement, cx))
        .unwrap_or_else(|| WindowBounds::centered(None, size(width, height), cx));
    let options = WindowOptions {
        window_bounds: Some(bounds),
        window_min_size: Some(size(min_width, min_height)),
        window_background: if has_backdrop() {
            WindowBackgroundAppearance::MicaBackdrop
        } else {
            WindowBackgroundAppearance::Opaque
        },
        app_id: Some(app.id.clone()),
        focus: show,
        show,
        ..TitleBar::window_options()
    };
    let opening = gpui_kit::open_window(options, cx, |window, cx| {
        window.set_window_title(&super::app_name(cx));
        window
            .observe_window_appearance(|window, cx| super::apply_theme(Some(window), cx))
            .detach();
        super::apply_theme(Some(window), cx);
        window.on_window_should_close(cx, |window, cx| {
            save_placement(window, cx);
            if super::settings(cx).close_to_tray && super::has_tray(cx) {
                hide(window, cx);
            } else {
                cx.quit();
            }
            false
        });
        cx.new(|cx| Workspace::new(window, cx))
    });
    cx.spawn(async move |cx| match opening.await {
        Ok((window, _)) => cx.update(|cx| cx.global_mut::<Shell>().window = Some(window)),
        Err(error) => {
            log::error!("the window did not open: {error:#}");
            cx.update(|cx| cx.quit());
        }
    })
    .detach();
}

pub fn show(cx: &mut App) {
    with_window(cx, |window, _| {
        #[cfg(windows)]
        native::show(window);
        window.activate_window();
    });
}

pub fn toggle(cx: &mut App) {
    let active = with_window(cx, |window, cx| {
        let active = window.is_window_active();
        if active {
            save_placement(window, cx);
            hide(window, cx);
        }
        active
    });
    if active == Some(false) {
        show(cx);
    }
}

fn hide(window: &Window, cx: &App) {
    if super::has_tray(cx) {
        #[cfg(windows)]
        native::hide(window);
        #[cfg(target_os = "macos")]
        cx.hide();
    } else {
        window.minimize_window();
    }
}

fn with_window<R>(cx: &mut App, act: impl FnOnce(&mut Window, &mut App) -> R) -> Option<R> {
    let window = super::shell(cx).window?;
    window.update(cx, |_, window, cx| act(window, cx)).ok()
}

pub fn remember_placement(cx: &mut App) {
    with_window(cx, |window, cx| save_placement(window, cx));
}

fn save_placement(window: &Window, cx: &mut App) {
    let current = window.window_bounds();
    let bounds = current.get_bounds();
    let placement = Placement {
        x: bounds.origin.x.into(),
        y: bounds.origin.y.into(),
        width: bounds.size.width.into(),
        height: bounds.size.height.into(),
        maximized: matches!(current, WindowBounds::Maximized(_)),
    };
    let mut settings = super::settings(cx).clone();
    settings.window = Some(placement);
    if let Err(error) = cx.global_mut::<Shell>().settings.set(settings) {
        log::warn!("the window placement is not saved: {error}");
    }
}

/// `None` when the monitor the window was on is gone.
fn restore(saved: Placement, cx: &App) -> Option<WindowBounds> {
    let bounds = Bounds::new(
        point(px(saved.x), px(saved.y)),
        size(px(saved.width), px(saved.height)),
    );
    let visible = cx
        .displays()
        .iter()
        .any(|display| title_is_reachable(bounds, display.bounds()));
    visible.then_some(if saved.maximized {
        WindowBounds::Maximized(bounds)
    } else {
        WindowBounds::Windowed(bounds)
    })
}

fn title_is_reachable(window: Bounds<gpui_kit::Pixels>, display: Bounds<gpui_kit::Pixels>) -> bool {
    let grip = point(window.center().x, window.origin.y + px(16.));
    display.contains(&grip)
}

/// Mica exists since Windows 11 22H2. Elsewhere the window is opaque.
pub fn has_backdrop() -> bool {
    #[cfg(windows)]
    return native::build_number() >= 22621;
    #[cfg(not(windows))]
    false
}

/// The frame and Mica follow the theme of the app, not only of the system.
pub fn match_frame(window: &Window, cx: &App) {
    let dark = cx.theme().mode.is_dark();
    #[cfg(windows)]
    native::set_dark_frame(window, dark);
    #[cfg(not(windows))]
    let _ = (window, dark);
}

#[cfg(windows)]
mod native {
    use std::sync::OnceLock;

    use gpui_kit::Window;
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    use windows_sys::Wdk::System::SystemServices::RtlGetVersion;
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::Graphics::Dwm::{DWMWA_USE_IMMERSIVE_DARK_MODE, DwmSetWindowAttribute};
    use windows_sys::Win32::System::SystemInformation::OSVERSIONINFOW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{SW_HIDE, SW_SHOW, ShowWindowAsync};

    fn handle(window: &Window) -> Option<HWND> {
        // `Window` has its own method with the same name.
        match HasWindowHandle::window_handle(window).ok()?.as_raw() {
            RawWindowHandle::Win32(handle) => Some(handle.hwnd.get() as HWND),
            _ => None,
        }
    }

    // The async variant returns at once. ShowWindow would call GPUI's window
    // procedure while the app is still borrowed.
    fn set_shown(window: &Window, command: i32) {
        if let Some(handle) = handle(window) {
            // SAFETY: the handle belongs to a live window of this process.
            unsafe { ShowWindowAsync(handle, command) };
        }
    }

    pub fn show(window: &Window) {
        set_shown(window, SW_SHOW);
    }

    pub fn hide(window: &Window) {
        set_shown(window, SW_HIDE);
    }

    pub fn set_dark_frame(window: &Window, dark: bool) {
        let Some(handle) = handle(window) else {
            return;
        };
        let value = i32::from(dark);
        // SAFETY: the pointer and the size describe `value`, which outlives the call.
        unsafe {
            DwmSetWindowAttribute(
                handle,
                DWMWA_USE_IMMERSIVE_DARK_MODE as u32,
                (&raw const value).cast(),
                size_of_val(&value) as u32,
            );
        }
    }

    pub fn build_number() -> u32 {
        static BUILD: OnceLock<u32> = OnceLock::new();
        *BUILD.get_or_init(|| {
            let mut version = OSVERSIONINFOW {
                dwOSVersionInfoSize: size_of::<OSVERSIONINFOW>() as u32,
                ..Default::default()
            };
            // SAFETY: the structure is valid and its size field is filled in.
            unsafe { RtlGetVersion(&mut version) };
            version.dwBuildNumber
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_from_a_missing_monitor_is_not_restored() {
        let display = Bounds::new(point(px(0.), px(0.)), size(px(1920.), px(1080.)));
        let at = |x: f32, y: f32| Bounds::new(point(px(x), px(y)), size(px(800.), px(600.)));
        assert!(title_is_reachable(at(100., 100.), display));
        assert!(title_is_reachable(at(-300., 0.), display));
        assert!(!title_is_reachable(at(2500., 100.), display));
        assert!(!title_is_reachable(at(100., -100.), display));
    }
}
