use gpui_kit::component::input::{Input, InputEvent, InputState};
use gpui_kit::component::switch::Switch;
use gpui_kit::component::{StyledExt as _, WindowExt as _};
use gpui_kit::{
    App, AppContext as _, Context, Entity, IntoElement, ParentElement as _, Render, Styled as _,
    Subscription, Window, div,
};
use rust_i18n::t;
use serde_json::json;

use crate::api::{Environment, VariableInput};
use crate::backend;
use crate::store::Store;
use crate::ui::widgets::{act, choice, dialog_buttons, field, open_dialog, tr};

struct VariableDialog {
    name: String,
    value: Entity<InputState>,
    /// `None` means a new environment.
    environment: Option<String>,
    secret: bool,
    _submit: Subscription,
}

/// Gives a value to a variable that a request uses.
pub fn open(name: &str, window: &mut Window, cx: &mut App) {
    let store = Store::get(cx);
    let environment = store.environment().or(store.environments().first());
    let environment = environment.map(|item| item.id.clone());
    let value = cx.new(|cx| InputState::new(window, cx));
    let view = cx.new(|cx| VariableDialog {
        name: name.into(),
        environment,
        secret: false,
        _submit: cx.subscribe_in(
            &value,
            window,
            |this: &mut VariableDialog, _, event, window, cx| {
                if matches!(event, InputEvent::PressEnter { .. }) {
                    this.submit(window, cx);
                }
            },
        ),
        value: value.clone(),
    });
    let title = t!("environments.create_variable", name = name);
    open_dialog(title, 420., view, window, cx);
    value.update(cx, |value, cx| value.focus(window, cx));
}

impl VariableDialog {
    fn submit(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let store = Store::get(cx);
        let Some(project) = store.project_id().map(str::to_string) else {
            return;
        };
        let existing = self.environment.as_ref();
        let existing =
            existing.and_then(|id| store.environments().iter().find(|item| item.id == *id));
        let mut variables: Vec<VariableInput> = existing
            .map(|item| item.variables.as_slice())
            .unwrap_or_default()
            .iter()
            .filter(|item| item.enabled || item.key != self.name)
            .map(VariableInput::from)
            .collect();
        variables.push(VariableInput {
            id: None,
            key: self.name.clone(),
            value: Some(self.value.read(cx).value().to_string()),
            secret: self.secret,
            enabled: true,
        });
        let id = existing.map(|item| item.id.clone());
        let new = json!({
            "project_id": project,
            "name": t!("environments.default_name"),
        });
        let call = backend::call(cx, move |client| {
            let id = match id {
                Some(id) => id,
                None => client.post::<Environment>("/api/environments", &new)?.id,
            };
            client.patch::<Environment>(
                &format!("/api/environments/{id}"),
                &json!({"variables": variables}),
            )
        });
        window.close_dialog(cx);
        act(call, window, cx, |environment, _, cx| {
            Store::global(cx).update(cx, |store, cx| {
                store.select_environment(Some(environment.id), cx);
                store.refresh(cx);
            });
        });
    }
}

impl Render for VariableDialog {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let mut environments: Vec<_> = Store::get(cx)
            .environments()
            .iter()
            .map(|item| (Some(item.id.clone()), tr(&item.name)))
            .collect();
        environments.push((None, tr(t!("environments.new"))));
        let secret = self.secret;
        self.value
            .update(cx, |value, cx| value.set_masked(secret, window, cx));
        let (choosing, saving) = (cx.entity(), cx.entity());
        div()
            .v_flex()
            .gap_4()
            .child(field(
                t!("requests.value"),
                Input::new(&self.value)
                    .id("variable-value")
                    .aria_label(tr(t!("requests.value"))),
            ))
            .child(field(
                t!("environments.label"),
                div().h_flex().child(choice(
                    "variable-environment",
                    t!("environments.label"),
                    environments,
                    &self.environment,
                    move |environment, _, cx| {
                        choosing.update(cx, |this, cx| {
                            this.environment = environment;
                            cx.notify();
                        });
                    },
                )),
            ))
            .child(
                Switch::new("variable-secret")
                    .label(tr(t!("environments.secret")))
                    .checked(self.secret)
                    .on_change(cx.listener(|this, value: &bool, _, cx| {
                        this.secret = *value;
                        cx.notify();
                    })),
            )
            .child(dialog_buttons(
                t!("common.create"),
                true,
                false,
                move |window, cx| saving.update(cx, |this, cx| this.submit(window, cx)),
            ))
    }
}
