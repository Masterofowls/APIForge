use gpui_kit::assets::IconName;
use gpui_kit::component::alert::Alert;
use gpui_kit::component::button::{Button, ButtonVariants as _};
use gpui_kit::component::checkbox::Checkbox;
use gpui_kit::component::input::{Input, InputEvent, InputState};
use gpui_kit::component::menu::{ContextMenuExt as _, PopupMenuItem};
use gpui_kit::component::{ActiveTheme as _, Disableable as _, StyledExt as _};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    AnyElement, App, AppContext as _, Context, Entity, InteractiveElement as _, IntoElement,
    ParentElement as _, Render, Role, SharedString, StatefulInteractiveElement as _, Styled as _,
    Subscription, Window, div, px,
};
use rust_i18n::t;
use serde_json::{Value, json};

use super::page;
use crate::api::{Environment, Variable, VariableInput};
use crate::backend;
use crate::spec;
use crate::store::{Store, StoreEvent};
use crate::ui::widgets::{act, ask_name, confirm, empty, field, hint, icon_button, say, tr};

struct Row {
    /// Stays the same while rows above are deleted.
    number: usize,
    id: Option<String>,
    key: Entity<InputState>,
    value: Entity<InputState>,
    secret: bool,
    enabled: bool,
    /// The backend holds a secret that was not replaced here.
    keeps_secret: bool,
    _changes: [Subscription; 2],
}

struct Form {
    environment: Environment,
    name: Entity<InputState>,
    rows: Vec<Row>,
    next: usize,
    rename_everywhere: bool,
    pending: bool,
    _name: Subscription,
}

pub struct EnvironmentsScreen {
    form: Option<Form>,
    _subscriptions: [Subscription; 1],
}

fn copy_name(name: &str) -> String {
    let name = t!("common.copy_name", name = name);
    name.chars().take(200).collect()
}

impl EnvironmentsScreen {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let store = Store::global(cx);
        Self {
            form: None,
            _subscriptions: [
                cx.subscribe_in(&store, window, |this, _, event, window, cx| match event {
                    StoreEvent::ProjectChanged => {
                        this.form = None;
                        cx.notify();
                    }
                    StoreEvent::Loaded => this.sync(window, cx),
                    StoreEvent::DraftReplaced(_) => {}
                }),
            ],
        }
    }

    /// Fields keep the language they were made in; unsaved changes matter more.
    pub fn translate(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.is_dirty(cx) {
            self.form = None;
            self.sync(window, cx);
        }
    }

    /// Shows what the store has, but never replaces changes that are not saved.
    fn sync(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let store = Store::get(cx);
        let id = self.form.as_ref().map(|form| form.environment.id.clone());
        let environments = store.environments();
        let same = environments
            .iter()
            .find(|item| Some(&item.id) == id.as_ref());
        if let (Some(same), Some(form)) = (same, &self.form)
            && (form.environment == *same || self.is_dirty(cx))
        {
            return;
        }
        let shown = same
            .or(store.environment())
            .or(environments.first())
            .cloned();
        self.form = shown.map(|environment| Self::form(environment, window, cx));
        cx.notify();
    }

    fn open(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        let environment = Store::get(cx)
            .environments()
            .iter()
            .find(|item| item.id == id);
        if let Some(environment) = environment.cloned() {
            self.form = Some(Self::form(environment, window, cx));
            cx.notify();
        }
    }

    /// Opens another environment; unsaved changes need a yes first.
    fn choose(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        let Some(form) = &self.form else {
            return self.open(id, window, cx);
        };
        if form.environment.id == id {
            return;
        }
        if !self.is_dirty(cx) {
            return self.open(id, window, cx);
        }
        let (this, id) = (cx.entity(), id.to_string());
        confirm(
            t!("requests.discard_title"),
            t!("requests.discard_text", name = form.environment.name),
            t!("requests.discard"),
            window,
            cx,
            move |window, cx| this.update(cx, |this, cx| this.open(&id, window, cx)),
        );
    }

    fn form(environment: Environment, window: &mut Window, cx: &mut Context<Self>) -> Form {
        let name = cx.new(|cx| InputState::new(window, cx).default_value(environment.name.clone()));
        let mut form = Form {
            rows: Vec::new(),
            next: 0,
            rename_everywhere: true,
            pending: false,
            _name: cx.subscribe(&name, |_, _, _: &InputEvent, cx| cx.notify()),
            name,
            environment,
        };
        for variable in form.environment.variables.clone() {
            Self::add_row(&mut form, Some(&variable), window, cx);
        }
        form
    }

    fn add_row(
        form: &mut Form,
        saved: Option<&Variable>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let number = form.next;
        form.next += 1;
        let secret = saved.is_some_and(|item| item.secret);
        let keeps_secret = saved.is_some_and(|item| item.value.is_none() && item.has_value);
        let key = cx.new(|cx| {
            InputState::new(window, cx)
                .default_value(saved.map(|item| item.key.clone()).unwrap_or_default())
        });
        let value = cx.new(|cx| {
            let value = saved.and_then(|item| item.value.clone());
            let state = InputState::new(window, cx)
                .masked(secret)
                .default_value(value.unwrap_or_default());
            if keeps_secret {
                state.placeholder(tr(t!("environments.secret_saved")))
            } else {
                state
            }
        });
        form.rows.push(Row {
            number,
            id: saved.map(|item| item.id.clone()),
            secret,
            enabled: saved.is_none_or(|item| item.enabled),
            keeps_secret,
            _changes: [
                cx.subscribe(&key, |_, _, _: &InputEvent, cx| cx.notify()),
                cx.subscribe(&value, move |this, _, event, cx| {
                    if matches!(event, InputEvent::Change) {
                        this.change(number, |row| row.keeps_secret = false, cx);
                    }
                }),
            ],
            key,
            value,
        });
    }

    fn change(&mut self, number: usize, change: impl FnOnce(&mut Row), cx: &mut Context<Self>) {
        let rows = self.form.as_mut().map(|form| &mut form.rows);
        if let Some(row) = rows.and_then(|rows| rows.iter_mut().find(|row| row.number == number)) {
            change(row);
            cx.notify();
        }
    }

    // Reading the form

    /// Rows without a name and a value do not count.
    fn variables(&self, cx: &App) -> Vec<VariableInput> {
        let rows = self.form.as_ref().map(|form| form.rows.as_slice());
        rows.unwrap_or_default()
            .iter()
            .map(|row| VariableInput {
                id: row.id.clone(),
                key: row.key.read(cx).value().trim().to_string(),
                value: (!row.keeps_secret).then(|| row.value.read(cx).value().to_string()),
                secret: row.secret,
                enabled: row.enabled,
            })
            .filter(|row| !row.key.is_empty() || row.value.as_ref().is_none_or(|v| !v.is_empty()))
            .collect()
    }

    fn is_dirty(&self, cx: &App) -> bool {
        let Some(form) = &self.form else {
            return false;
        };
        let saved: Vec<_> = form
            .environment
            .variables
            .iter()
            .map(VariableInput::from)
            .collect();
        form.name.read(cx).value().as_ref() != form.environment.name || self.variables(cx) != saved
    }

    /// Old and new names of the renamed variables.
    fn renamed(&self, variables: &[VariableInput]) -> Vec<(String, String)> {
        let saved = self
            .form
            .as_ref()
            .map(|form| form.environment.variables.as_slice());
        let saved = saved.unwrap_or_default();
        variables
            .iter()
            .filter_map(|item| {
                let old = saved.iter().find(|old| Some(&old.id) == item.id.as_ref())?;
                (!item.key.is_empty() && old.key != item.key)
                    .then(|| (old.key.clone(), item.key.clone()))
            })
            .collect()
    }

    // Actions

    fn save(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let mut variables = self.variables(cx);
        let renamed = self.renamed(&variables);
        let Some(form) = &mut self.form else {
            return;
        };
        let everywhere = form.rename_everywhere && !renamed.is_empty();
        if everywhere {
            for value in variables.iter_mut().filter_map(|item| item.value.as_mut()) {
                for (old, new) in &renamed {
                    *value = spec::rename_in_text(value, old, new);
                }
            }
        }
        let Some(project) = Store::get(cx).project_id().map(str::to_string) else {
            return;
        };
        let id = form.environment.id.clone();
        let name = form.name.read(cx).value().trim().to_string();
        let names = if everywhere { renamed } else { Vec::new() };
        let sent = names.clone();
        let call = backend::call(cx, move |client| {
            // Before saving, because the backend looks for the old name in this
            // environment as well.
            for (old, new) in &sent {
                client.post::<Value>(
                    &format!("/api/projects/{project}/variables/rename"),
                    &json!({"old_key": old, "new_key": new}),
                )?;
            }
            client.patch::<Environment>(
                &format!("/api/environments/{id}"),
                &json!({"name": name, "variables": variables}),
            )
        });
        form.pending = true;
        cx.notify();
        cx.spawn_in(window, async move |this, cx| {
            let result = call.await;
            let _ = this.update_in(cx, |this, window, cx| match result {
                Ok(saved) => {
                    this.form = Some(Self::form(saved, window, cx));
                    cx.notify();
                    Store::global(cx).update(cx, |store, cx| {
                        for (old, new) in &names {
                            store.variable_renamed(old, new, cx);
                        }
                        store.refresh(cx);
                    });
                    say(t!("common.saved"), window, cx);
                }
                Err(error) => {
                    if let Some(form) = &mut this.form {
                        form.pending = false;
                    }
                    cx.notify();
                    crate::ui::widgets::fail(error, window, cx);
                }
            });
        })
        .detach();
    }

    /// Shows the environment that a call has made.
    fn made(this: Entity<Self>, path: String, body: Value, window: &mut Window, cx: &mut App) {
        let call = backend::call(cx, move |client| client.post::<Environment>(&path, &body));
        act(call, window, cx, move |environment, window, cx| {
            this.update(cx, |this, cx| {
                this.form = Some(Self::form(environment, window, cx));
                cx.notify();
            });
            Store::global(cx).update(cx, |store, cx| store.refresh(cx));
        });
    }

    fn create(this: &Entity<Self>, window: &mut Window, cx: &mut App) {
        let this = this.clone();
        ask_name(
            t!("environments.new"),
            "",
            t!("common.create"),
            window,
            cx,
            move |name, window, cx| {
                let body = json!({"project_id": Store::get(cx).project_id(), "name": name});
                Self::made(this.clone(), "/api/environments".into(), body, window, cx);
            },
        );
    }

    fn duplicate(this: &Entity<Self>, item: &Environment, window: &mut Window, cx: &mut App) {
        let path = format!("/api/environments/{}/duplicate", item.id);
        let body = json!({"name": copy_name(&item.name)});
        Self::made(this.clone(), path, body, window, cx);
    }

    fn delete(this: &Entity<Self>, item: &Environment, window: &mut Window, cx: &mut App) {
        let (this, id) = (this.clone(), item.id.clone());
        confirm(
            t!("environments.delete"),
            t!("environments.delete_text", name = item.name),
            t!("common.delete"),
            window,
            cx,
            move |window, cx| {
                let (this, id) = (this.clone(), id.clone());
                let path = format!("/api/environments/{id}");
                let call = backend::call(cx, move |client| client.delete(&path));
                act(call, window, cx, move |(), _, cx| {
                    this.update(cx, |this, _| {
                        this.form.take_if(|form| form.environment.id == id);
                    });
                    Store::global(cx).update(cx, |store, cx| store.refresh(cx));
                });
            },
        );
    }

    // Drawing

    fn list(&self, cx: &Context<Self>) -> impl IntoElement {
        let shown = self.form.as_ref().map(|form| &form.environment.id);
        let hovered = cx.theme().list_hover;
        let items = Store::get(cx).environments().iter().map(|item| {
            let active = Some(&item.id) == shown;
            let (id, menu_item, this) = (item.id.clone(), item.clone(), cx.entity());
            div()
                .id(SharedString::from(format!("environment-{}", item.id)))
                .role(Role::ListItem)
                .aria_label(item.name.clone())
                .aria_selected(active)
                .tab_index(0)
                .px_2()
                .py_1p5()
                .rounded(cx.theme().radius)
                .text_sm()
                .truncate()
                .cursor_pointer()
                .when(active, |row| {
                    row.bg(cx.theme().sidebar_accent).font_medium()
                })
                .hover(|style| style.bg(hovered))
                .focus_visible(|style| style.bg(hovered))
                .on_click(cx.listener(move |this, _, window, cx| this.choose(&id, window, cx)))
                .child(item.name.clone())
                .context_menu(move |menu, _, _| {
                    let (copied, deleted) = (menu_item.clone(), menu_item.clone());
                    let (copying, deleting) = (this.clone(), this.clone());
                    menu.item(PopupMenuItem::new(tr(t!("common.duplicate"))).on_click(
                        move |_, window, cx| Self::duplicate(&copying, &copied, window, cx),
                    ))
                    .item(
                        PopupMenuItem::new(tr(t!("common.delete")))
                            .danger()
                            .on_click(move |_, window, cx| {
                                Self::delete(&deleting, &deleted, window, cx)
                            }),
                    )
                })
        });
        div()
            .id("environments")
            .role(Role::List)
            .aria_label(tr(t!("nav.environments")))
            .v_flex()
            .w(px(200.))
            .flex_none()
            .gap_0p5()
            .children(items)
    }

    fn row(&self, index: usize, row: &Row, cx: &Context<Self>) -> impl IntoElement {
        let number = row.number;
        let key = row.key.read(cx).value().trim().to_string();
        let bad_name = !key.is_empty() && !spec::is_variable_name(&key);
        let place = index + 1;
        div()
            .v_flex()
            .gap_1()
            .child(
                div()
                    .h_flex()
                    .gap_3()
                    .child(
                        Checkbox::new(("enabled", number))
                            .accessibility_label(tr(t!("requests.row_enabled", row = place)))
                            .checked(row.enabled)
                            .on_change(cx.listener(move |this, value: &bool, _, cx| {
                                let value = *value;
                                this.change(number, |row| row.enabled = value, cx);
                            })),
                    )
                    .child(
                        div().w(gpui_kit::relative(0.32)).flex_none().child(
                            Input::new(&row.key)
                                .id(("key", number))
                                .aria_label(tr(t!("requests.row_key", row = place))),
                        ),
                    )
                    .child(
                        div().flex_1().min_w_0().child(
                            Input::new(&row.value)
                                .id(("value", number))
                                .aria_label(tr(t!("requests.row_value", row = place))),
                        ),
                    )
                    .child(
                        div().w(px(90.)).flex_none().child(
                            Checkbox::new(("secret", number))
                                .label(tr(t!("environments.secret")))
                                .accessibility_label(tr(t!("environments.row_secret", row = place)))
                                .checked(row.secret)
                                .on_change(cx.listener(move |this, value: &bool, window, cx| {
                                    let value = *value;
                                    let mut input = None;
                                    this.change(
                                        number,
                                        |row| {
                                            row.secret = value;
                                            input = Some(row.value.clone());
                                        },
                                        cx,
                                    );
                                    if let Some(input) = input {
                                        input.update(cx, |input, cx| {
                                            input.set_masked(value, window, cx);
                                        });
                                    }
                                })),
                        ),
                    )
                    .child(
                        icon_button(
                            ("delete-variable", number),
                            IconName::Trash,
                            t!("requests.row_delete", row = place),
                        )
                        .on_click(cx.listener(move |this, _, _, cx| {
                            if let Some(form) = &mut this.form {
                                form.rows.retain(|row| row.number != number);
                            }
                            cx.notify();
                        })),
                    ),
            )
            .when(bad_name, |this| {
                this.child(
                    div()
                        .pl_8()
                        .text_sm()
                        .text_color(cx.theme().danger)
                        .child(tr(t!("environments.invalid_name"))),
                )
            })
    }

    fn editor(&self, form: &Form, cx: &Context<Self>) -> impl IntoElement {
        let variables = self.variables(cx);
        let invalid = variables
            .iter()
            .any(|item| !spec::is_variable_name(&item.key));
        let named = !form.name.read(cx).value().trim().is_empty();
        let renamed = !invalid && !self.renamed(&variables).is_empty();
        let ready = self.is_dirty(cx) && named && !invalid;
        let (copied, deleted) = (form.environment.clone(), form.environment.clone());
        let (copying, deleting) = (cx.entity(), cx.entity());
        div()
            .v_flex()
            .flex_1()
            .min_w_0()
            .gap_4()
            .child(
                div()
                    .h_flex()
                    .items_end()
                    .gap_2()
                    .child(
                        div().flex_1().max_w(px(360.)).child(field(
                            t!("common.name"),
                            Input::new(&form.name)
                                .id("environment-name")
                                .aria_label(tr(t!("common.name"))),
                        )),
                    )
                    .child(
                        Button::new("save-environment")
                            .primary()
                            .label(tr(t!("common.save")))
                            .disabled(!ready)
                            .loading(form.pending)
                            .on_click(cx.listener(|this, _, window, cx| this.save(window, cx))),
                    )
                    .child(
                        icon_button("duplicate", IconName::Copy, t!("common.duplicate")).on_click(
                            move |_, window, cx| Self::duplicate(&copying, &copied, window, cx),
                        ),
                    )
                    .child(
                        icon_button("delete", IconName::Trash, t!("environments.delete")).on_click(
                            move |_, window, cx| {
                                Self::delete(&deleting, &deleted, window, cx);
                            },
                        ),
                    ),
            )
            .when(renamed, |this| {
                this.child(
                    Checkbox::new("rename-everywhere")
                        .label(tr(t!("environments.rename_everywhere")))
                        .checked(form.rename_everywhere)
                        .on_change(cx.listener(|this, value: &bool, _, cx| {
                            if let Some(form) = &mut this.form {
                                form.rename_everywhere = *value;
                            }
                            cx.notify();
                        })),
                )
            })
            .children(
                form.rows
                    .iter()
                    .enumerate()
                    .map(|(index, row)| self.row(index, row, cx)),
            )
            .child(
                div().h_flex().child(
                    Button::new("add-variable")
                        .icon(IconName::Plus)
                        .label(tr(t!("environments.add_variable")))
                        .on_click(cx.listener(|this, _, window, cx| {
                            if let Some(form) = &mut this.form {
                                Self::add_row(form, None, window, cx);
                                if let Some(row) = form.rows.last() {
                                    row.key.update(cx, |key, cx| key.focus(window, cx));
                                }
                                cx.notify();
                            }
                        })),
                ),
            )
            .child(hint(t!("environments.secret_hint"), cx))
    }
}

impl Render for EnvironmentsScreen {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let this = cx.entity();
        let create = Button::new("new-environment")
            .primary()
            .label(tr(t!("environments.new")))
            .on_click(move |_, window, cx| Self::create(&this, window, cx))
            .into_any_element();
        let store = Store::get(cx);
        let (content, actions): (AnyElement, _) = match (&self.form, store.error()) {
            (Some(form), _) => (
                div()
                    .h_flex()
                    .items_start()
                    .gap_6()
                    .child(self.list(cx))
                    .child(self.editor(form, cx))
                    .into_any_element(),
                Some(create),
            ),
            (None, Some(error)) => (
                Alert::error("environments-error", error.to_string()).into_any_element(),
                None,
            ),
            (None, None) => (
                empty(
                    t!("environments.empty_title"),
                    t!("environments.empty_text"),
                    Some(create),
                    cx,
                )
                .into_any_element(),
                None,
            ),
        };
        page(
            "environments-page",
            tr(t!("nav.environments")),
            actions,
            content,
        )
    }
}
