use gpui_kit::component::alert::Alert;
use gpui_kit::component::button::{Button, ButtonVariants as _};
use gpui_kit::component::radio::RadioGroup;
use gpui_kit::component::switch::Switch;
use gpui_kit::component::{StyledExt as _, WindowExt as _};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    App, AppContext as _, Context, IntoElement, ParentElement as _, Render, Styled as _, Window,
    div,
};
use rust_i18n::t;

use crate::backend;
use crate::shell;
use crate::store::Store;
use crate::ui::widgets::{field, hint, open_dialog, say, tr};

struct Backup {
    all: bool,
    secrets: bool,
    pending: bool,
}

pub fn open(window: &mut Window, cx: &mut App) {
    let view = cx.new(|_| Backup {
        all: true,
        secrets: false,
        pending: false,
    });
    open_dialog(t!("backup.title"), 500., view, window, cx);
}

impl Backup {
    fn create(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let mut path = format!("/api/backup?secrets={}", self.secrets);
        if !self.all
            && let Some(project) = Store::get(cx).project_id()
        {
            path = format!("{path}&project_id={}", backend::query(project));
        }
        let day = jiff::ZonedDateTime::now().date();
        let chosen = shell::choose_save_path(&format!("apiforge-{day}.apiforge"), cx);
        cx.spawn_in(window, async move |this, cx| {
            let Some(target) = chosen.await else {
                return;
            };
            let shown = target.display().to_string();
            let Ok(call) = this.update(cx, |this, cx| {
                this.pending = true;
                cx.notify();
                backend::call(cx, move |client| client.download(&path, &target))
            }) else {
                return;
            };
            let result = call.await;
            let _ = this.update_in(cx, |this, window, cx| {
                this.pending = false;
                cx.notify();
                match result {
                    Ok(()) => {
                        window.close_dialog(cx);
                        say(t!("response.saved", path = shown), window, cx);
                    }
                    Err(error) => crate::ui::widgets::fail(error, window, cx),
                }
            });
        })
        .detach();
    }
}

impl Render for Backup {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let project = Store::get(cx).project().map(|item| item.name.clone());
        div()
            .v_flex()
            .gap_4()
            .child(hint(t!("backup.text"), cx))
            .child(field(
                t!("backup.scope"),
                RadioGroup::vertical("backup-scope")
                    .children([
                        t!("backup.scope_all").to_string(),
                        project.unwrap_or_default(),
                    ])
                    .selected_index(Some(usize::from(!self.all)))
                    .on_change(cx.listener(|this, index: &usize, _, cx| {
                        this.all = *index == 0;
                        cx.notify();
                    })),
            ))
            .child(
                Switch::new("backup-secrets")
                    .label(tr(t!("backup.secrets")))
                    .checked(self.secrets)
                    .on_change(cx.listener(|this, value: &bool, _, cx| {
                        this.secrets = *value;
                        cx.notify();
                    })),
            )
            .when(self.secrets, |this| {
                this.child(Alert::warning(
                    "secrets-warning",
                    tr(t!("backup.secrets_warning")),
                ))
            })
            .child(hint(t!("backup.restore_text"), cx))
            .child(
                div()
                    .h_flex()
                    .justify_between()
                    .child(
                        Button::new("restore")
                            .label(tr(t!("backup.restore")))
                            .on_click(|_, window, cx| {
                                window.close_dialog(cx);
                                shell::choose_files(cx);
                            }),
                    )
                    .child(
                        Button::new("create-backup")
                            .primary()
                            .loading(self.pending)
                            .label(tr(t!("backup.create")))
                            .on_click(cx.listener(|this, _, window, cx| this.create(window, cx))),
                    ),
            )
    }
}
