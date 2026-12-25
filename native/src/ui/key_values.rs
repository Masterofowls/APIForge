//! A table of names and values with one empty row at the end.

use gpui_kit::assets::IconName;
use gpui_kit::component::button::Button;
use gpui_kit::component::checkbox::Checkbox;
use gpui_kit::component::input::{Input, InputEvent, InputState};
use gpui_kit::component::list::ListState;
use gpui_kit::component::{Sizable as _, StyledExt as _};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    AppContext as _, Context, Entity, EventEmitter, InteractiveElement as _, IntoElement,
    ParentElement as _, Render, Styled as _, Subscription, Window, div, px,
};
use rust_i18n::t;

use super::suggest::Suggestions;
use super::widgets::{choice, icon_button, options, tr};
use crate::api::{FieldType, FormField, KeyValue, StoredFile};
use crate::backend;

#[derive(Clone, Copy, PartialEq)]
pub enum Kind {
    Params,
    Headers,
    Form,
    /// Rows may hold a file instead of a text.
    Multipart,
}

struct Row {
    id: u64,
    key: Entity<InputState>,
    value: Entity<InputState>,
    keys: Entity<ListState<Suggestions>>,
    values: Entity<ListState<Suggestions>>,
    enabled: bool,
    kind: FieldType,
    file: Option<StoredFile>,
    _changes: [Subscription; 2],
}

pub struct KeyValues {
    kind: Kind,
    rows: Vec<Row>,
    next: u64,
}

/// The rows have changed; read them with [`KeyValues::fields`].
pub struct RowsChanged;

impl EventEmitter<RowsChanged> for KeyValues {}

impl From<&KeyValue> for FormField {
    fn from(row: &KeyValue) -> Self {
        Self {
            key: row.key.clone(),
            value: row.value.clone(),
            enabled: row.enabled,
            kind: FieldType::Text,
            file_id: None,
            file_name: None,
        }
    }
}

impl From<FormField> for KeyValue {
    fn from(field: FormField) -> Self {
        Self {
            key: field.key,
            value: field.value,
            enabled: field.enabled,
        }
    }
}

impl KeyValues {
    pub fn new(
        kind: Kind,
        fields: impl IntoIterator<Item = FormField>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let mut table = Self {
            kind,
            rows: Vec::new(),
            next: 0,
        };
        for field in fields {
            table.add(field, window, cx);
        }
        table.add_empty(window, cx);
        table
    }

    /// The rows without the empty ones.
    pub fn fields(&self, cx: &Context<Self>) -> Vec<FormField> {
        self.rows
            .iter()
            .map(|row| FormField {
                key: row.key.read(cx).value().to_string(),
                value: row.value.read(cx).value().to_string(),
                enabled: row.enabled,
                kind: row.kind,
                file_id: row.file.as_ref().map(|file| file.id.clone()),
                file_name: row.file.as_ref().map(|file| file.name.clone()),
            })
            .filter(|row| !row.key.is_empty() || !row.value.is_empty() || row.file_id.is_some())
            .collect()
    }

    fn add(&mut self, field: FormField, window: &mut Window, cx: &mut Context<Self>) {
        self.next += 1;
        let id = self.next;
        let key = cx.new(|cx| {
            InputState::new(window, cx)
                .default_value(field.key)
                .placeholder(tr(t!("requests.key")))
        });
        let value = cx.new(|cx| {
            InputState::new(window, cx)
                .default_value(field.value)
                .placeholder(tr(t!("requests.value")))
        });
        let changed = |this: &mut Self,
                       _: &Entity<InputState>,
                       event: &InputEvent,
                       window: &mut Window,
                       cx: &mut Context<Self>| {
            if matches!(event, InputEvent::Change) {
                this.changed(window, cx);
            }
        };
        self.rows.push(Row {
            id,
            keys: Suggestions::attach(&key, self.kind == Kind::Headers, window, cx),
            values: Suggestions::attach(&value, false, window, cx),
            _changes: [
                cx.subscribe_in(&key, window, changed),
                cx.subscribe_in(&value, window, changed),
            ],
            key,
            value,
            enabled: field.enabled,
            kind: field.kind,
            file: field.file_id.map(|id| StoredFile {
                id,
                name: field.file_name.unwrap_or_default(),
            }),
        });
    }

    fn add_empty(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.add(
            FormField::from(&KeyValue {
                enabled: true,
                ..KeyValue::default()
            }),
            window,
            cx,
        );
    }

    fn changed(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let last_is_used = self.rows.last().is_none_or(|row| {
            !row.key.read(cx).value().is_empty()
                || !row.value.read(cx).value().is_empty()
                || row.file.is_some()
        });
        if last_is_used {
            self.add_empty(window, cx);
        }
        cx.emit(RowsChanged);
        cx.notify();
    }

    fn change_row(
        &mut self,
        id: u64,
        window: &mut Window,
        cx: &mut Context<Self>,
        change: impl FnOnce(&mut Row),
    ) {
        if let Some(row) = self.rows.iter_mut().find(|row| row.id == id) {
            change(row);
            self.changed(window, cx);
        }
    }

    fn choose_file(&mut self, id: u64, window: &mut Window, cx: &mut Context<Self>) {
        let this = cx.entity();
        upload(window, cx, move |file, window, cx| {
            this.update(cx, |this, cx| {
                this.change_row(id, window, cx, |row| row.file = Some(file));
            });
        });
    }

    fn row(&self, index: usize, row: &Row, cx: &Context<Self>) -> impl IntoElement {
        let number = index + 1;
        let id = row.id;
        let last = number == self.rows.len();
        let this = cx.entity();
        let is_file = row.kind == FieldType::File;
        div()
            .id(("row", id))
            .h_flex()
            .gap_1()
            .py_0p5()
            .child(
                Checkbox::new(("enabled", id))
                    .accessibility_label(tr(t!("requests.row_enabled", row = number)))
                    .checked(row.enabled)
                    .on_change(cx.listener(move |this, value: &bool, window, cx| {
                        let value = *value;
                        this.change_row(id, window, cx, |row| row.enabled = value);
                    })),
            )
            .child(
                div().flex_1().min_w_0().child(
                    Input::new(&row.key)
                        .id(("key", id))
                        .small()
                        .list(&row.keys)
                        .aria_label(tr(t!("requests.row_key", row = number))),
                ),
            )
            .when(self.kind == Kind::Multipart, |line| {
                line.child(choice(
                    ("type", id),
                    t!("requests.row_type", row = number),
                    options(FieldType::ALL, "requests.field_", FieldType::key),
                    &row.kind,
                    move |kind, window, cx| {
                        this.update(cx, |this, cx| {
                            this.change_row(id, window, cx, |row| {
                                row.kind = kind;
                                row.file = None;
                            });
                        });
                    },
                ))
            })
            .child(div().flex_1().min_w_0().map(|cell| {
                if is_file {
                    let name = row.file.as_ref().map(|file| file.name.clone());
                    cell.child(
                        Button::new(("file", id))
                            .small()
                            .outline()
                            .icon(IconName::Paperclip)
                            .label(name.map_or_else(|| tr(t!("requests.choose_file")), tr))
                            .on_click(cx.listener(move |this, _, window, cx| {
                                this.choose_file(id, window, cx);
                            })),
                    )
                } else {
                    cell.child(
                        Input::new(&row.value)
                            .id(("value", id))
                            .small()
                            .list(&row.values)
                            .aria_label(tr(t!("requests.row_value", row = number))),
                    )
                }
            }))
            .child(div().w(px(28.)).flex_none().when(!last, |cell| {
                cell.child(
                    icon_button(
                        ("delete", id),
                        IconName::X,
                        t!("requests.row_delete", row = number),
                    )
                    .on_click(cx.listener(move |this, _, window, cx| {
                        this.rows.retain(|row| row.id != id);
                        this.changed(window, cx);
                    })),
                )
            }))
    }
}

impl Render for KeyValues {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let rows: Vec<_> = self
            .rows
            .iter()
            .enumerate()
            .map(|(index, row)| self.row(index, row, cx).into_any_element())
            .collect();
        div().v_flex().children(rows)
    }
}

/// Asks for a file and gives it to the backend, which keeps it for sending.
pub fn upload(
    window: &mut Window,
    cx: &mut gpui_kit::App,
    done: impl FnOnce(StoredFile, &mut Window, &mut gpui_kit::App) + 'static,
) {
    let chosen = crate::shell::choose_file(cx);
    window
        .spawn(cx, async move |cx| {
            let Some(path) = chosen.await else {
                return;
            };
            let _ = cx.update(|window, cx| {
                let call = backend::call(cx, move |client| client.upload("/api/files", &path));
                super::widgets::act(call, window, cx, done);
            });
        })
        .detach();
}
