//! The colors come from `assets/theme.json`; everything it leaves out keeps
//! the GPUI Kit default.

use gpui_kit::App;
use gpui_kit::component::highlighter::HighlightTheme;
use gpui_kit::component::{Theme, ThemeRegistry, ThemeSet};

const THEME: &str = include_str!("../../assets/theme.json");

/// A theme without colors for code would keep those of the theme before it.
/// They are added here because the registry applies its own copies again.
fn with_code_colors(source: &str) -> serde_json::Result<String> {
    let mut set: ThemeSet = serde_json::from_str(source)?;
    for theme in &mut set.themes {
        let code = if theme.mode.is_dark() {
            HighlightTheme::default_dark()
        } else {
            HighlightTheme::default_light()
        };
        let mut style = code.style.clone();
        style.editor_background = None;
        theme.highlight.get_or_insert(style);
    }
    serde_json::to_string(&set)
}

pub fn init(cx: &mut App) {
    let themes = with_code_colors(THEME).map_err(Into::into);
    let registry = ThemeRegistry::global_mut(cx);
    if let Err(error) = themes.and_then(|themes| registry.load_themes_from_str(&themes)) {
        log::error!("assets/theme.json: {error:#}");
        return;
    }
    let find = |name: &str| ThemeRegistry::global(cx).themes().get(name).cloned();
    let (Some(light), Some(dark)) = (find("App Light"), find("App Dark")) else {
        log::error!("assets/theme.json must contain \"App Light\" and \"App Dark\"");
        return;
    };
    Theme::update(cx, |theme| {
        theme.light_theme = light;
        theme.dark_theme = dark;
        if cfg!(windows) {
            theme.font_family = "Segoe UI Variable Text".into();
        }
    });
}

#[cfg(test)]
mod tests {
    use gpui_kit::TestAppContext;
    use gpui_kit::component::{ActiveTheme as _, ThemeMode};

    use super::*;
    use crate::testing::TempDir;

    #[gpui_kit::test]
    fn both_themes_of_the_file_are_used(cx: &mut TestAppContext) {
        let folder = TempDir::new();
        cx.update(|cx| {
            crate::shell::init_for_tests(folder.path(), "", cx);
        });
        cx.update(|cx| {
            Theme::change(ThemeMode::Light, None, cx);
            let light = cx.theme().primary;
            Theme::change(ThemeMode::Dark, None, cx);
            assert_ne!(cx.theme().primary, light);
            assert_eq!(cx.theme().highlight_theme.appearance, ThemeMode::Dark);
            assert_eq!(cx.theme().theme_name().as_ref(), "App Dark");
        });
    }
}
