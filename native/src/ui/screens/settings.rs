use gpui_kit::component::alert::Alert;
use gpui_kit::component::button::{Button, ButtonVariants as _};
use gpui_kit::component::radio::RadioGroup;
use gpui_kit::component::switch::Switch;
use gpui_kit::component::{Disableable as _, StyledExt as _};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    Context, IntoElement, ParentElement as _, Render, SharedString, Styled as _, Subscription,
    Window, div,
};
use rust_i18n::t;

use super::{page, section};
use crate::shell;
use crate::shell::settings::{Language, Settings, ThemeChoice};
use crate::shell::updates::{UpdateStatus, Updates};
use crate::ui::dialogs;
use crate::ui::widgets::{hint, tr};

const THEMES: [ThemeChoice; 3] = [ThemeChoice::System, ThemeChoice::Light, ThemeChoice::Dark];
const LANGUAGES: [Language; 2] = [Language::En, Language::Ru];

pub struct SettingsScreen {
    /// Read once: asking the system on every frame is slow.
    autostart: bool,
    error: Option<SharedString>,
    _updates: Subscription,
}

impl SettingsScreen {
    pub fn new(cx: &mut Context<Self>) -> Self {
        Self {
            autostart: shell::autostart_enabled(cx),
            error: None,
            _updates: cx.observe(&Updates::global(cx), |_, _, cx| cx.notify()),
        }
    }

    fn change(
        &mut self,
        window: &mut Window,
        cx: &mut Context<Self>,
        change: impl FnOnce(&mut Settings),
    ) {
        let result = shell::change_settings(window, cx, change);
        self.report(result.err().map(|error| error.to_string()), cx);
    }

    fn set_autostart(&mut self, enabled: bool, cx: &mut Context<Self>) {
        let result = shell::set_autostart(enabled, cx);
        self.autostart = shell::autostart_enabled(cx);
        self.report(result.err().map(|error| error.to_string()), cx);
    }

    fn updates(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let updates = Updates::global(cx);
        let status = updates.read(cx).status().clone();
        let version = t!("updates.version", version = env!("CARGO_PKG_VERSION"));
        let text = match &status {
            UpdateStatus::Unavailable => Some(t!("updates.unavailable")),
            UpdateStatus::Idle | UpdateStatus::Failed(_) => None,
            UpdateStatus::Checking => Some(t!("updates.checking")),
            UpdateStatus::Downloading(percent) => {
                Some(t!("updates.downloading", percent = percent))
            }
            UpdateStatus::UpToDate => Some(t!("updates.up_to_date")),
            UpdateStatus::Ready(version) => Some(t!("updates.ready", version = version)),
        };
        let busy = matches!(
            status,
            UpdateStatus::Checking | UpdateStatus::Downloading(_)
        );
        let ready = matches!(status, UpdateStatus::Ready(_));
        let automatic = shell::settings(cx).check_updates;
        div()
            .v_flex()
            .items_start()
            .gap_3()
            .child(version.to_string())
            .when_some(text, |this, text| this.child(hint(text, cx)))
            .when_some(
                match &status {
                    UpdateStatus::Failed(reason) => Some(reason.clone()),
                    _ => None,
                },
                |this, reason| {
                    this.child(Alert::error(
                        "updates-error",
                        t!("updates.failed", reason = reason).to_string(),
                    ))
                },
            )
            .when(status != UpdateStatus::Unavailable, |this| {
                this.child(if ready {
                    Button::new("install-update")
                        .primary()
                        .label(t!("updates.install").to_string())
                        .on_click(move |_, _, cx| {
                            updates.update(cx, |updates, cx| updates.install(cx));
                        })
                } else {
                    Button::new("check-updates")
                        .label(t!("updates.check").to_string())
                        .disabled(busy)
                        .on_click(move |_, _, cx| {
                            updates.update(cx, |updates, cx| updates.check(cx));
                        })
                })
                .child(
                    Switch::new("check-updates-automatically")
                        .label(t!("updates.automatic").to_string())
                        .checked(automatic)
                        .on_change(cx.listener(|this, value: &bool, window, cx| {
                            let value = *value;
                            this.change(window, cx, |settings| settings.check_updates = value);
                        })),
                )
            })
    }

    fn report(&mut self, reason: Option<String>, cx: &mut Context<Self>) {
        self.error =
            reason.map(|reason| t!("settings.not_saved", reason = reason).to_string().into());
        cx.notify();
    }
}

impl Render for SettingsScreen {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let settings = shell::settings(cx).clone();
        let content = div()
            .v_flex()
            .gap_8()
            .when_some(self.error.clone(), |this, error| {
                this.child(Alert::error("settings-error", error))
            })
            .child(section(
                tr(t!("settings.theme")),
                RadioGroup::vertical("theme")
                    .children([
                        t!("settings.theme_system").to_string(),
                        t!("settings.theme_light").to_string(),
                        t!("settings.theme_dark").to_string(),
                    ])
                    .selected_index(THEMES.iter().position(|theme| *theme == settings.theme))
                    .on_change(cx.listener(|this, index: &usize, window, cx| {
                        let theme = THEMES[*index];
                        this.change(window, cx, |settings| settings.theme = theme);
                    })),
            ))
            .child(section(
                tr(t!("settings.language")),
                RadioGroup::vertical("language")
                    .children(["English", "Русский"])
                    .selected_index(
                        LANGUAGES
                            .iter()
                            .position(|language| *language == settings.language),
                    )
                    .on_change(cx.listener(|this, index: &usize, window, cx| {
                        let language = LANGUAGES[*index];
                        this.change(window, cx, |settings| settings.language = language);
                    })),
            ))
            .child(section(
                tr(t!("settings.window")),
                div()
                    .v_flex()
                    .items_start()
                    .gap_3()
                    .when(shell::has_tray(cx), |this| {
                        this.child(
                            Switch::new("close-to-tray")
                                .label(t!("settings.close_to_tray").to_string())
                                .checked(settings.close_to_tray)
                                .on_change(cx.listener(|this, value: &bool, window, cx| {
                                    let value = *value;
                                    this.change(window, cx, |settings| {
                                        settings.close_to_tray = value;
                                    });
                                })),
                        )
                    })
                    .child(
                        Switch::new("autostart")
                            .label(t!("settings.autostart").to_string())
                            .checked(self.autostart)
                            .on_change(cx.listener(|this, value: &bool, _, cx| {
                                this.set_autostart(*value, cx);
                            })),
                    ),
            ))
            .child(section(
                tr(t!("backup.title")),
                div()
                    .v_flex()
                    .items_start()
                    .gap_3()
                    .child(hint(t!("backup.text"), cx))
                    .child(
                        Button::new("backup")
                            .label(tr(t!("backup.open")))
                            .on_click(|_, window, cx| dialogs::backup(window, cx)),
                    ),
            ))
            .child(section(tr(t!("settings.updates")), self.updates(cx)));
        page("settings", tr(t!("nav.settings")), None, content)
    }
}
