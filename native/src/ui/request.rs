//! The editor of one open request. It holds the text fields and writes every
//! change to the draft in the store.

use std::cell::RefCell;
use std::rc::Rc;

use gpui_kit::assets::IconName;
use gpui_kit::component::alert::Alert;
use gpui_kit::component::button::{Button, ButtonVariants as _};
use gpui_kit::component::input::{Editor, EditorState, Input, InputEvent, InputState};
use gpui_kit::component::list::ListState;
use gpui_kit::component::switch::Switch;
use gpui_kit::component::tab::{Tab as TabItem, TabBar};
use gpui_kit::component::{ActiveTheme as _, Disableable as _, Sizable as _, StyledExt as _};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    AnyElement, App, AppContext as _, ClipboardEntry, Context, Entity, InteractiveElement as _,
    IntoElement, ParentElement as _, Render, StatefulInteractiveElement as _, Styled as _,
    Subscription, Task, Window, div, px,
};
use rust_i18n::t;
use serde_json::json;

use super::auth::{AuthChanged, AuthEditor};
use super::checks::{Checks, ChecksChanged};
use super::dialogs;
use super::key_values::{KeyValues, Kind, RowsChanged, upload};
use super::suggest::{self, SharedSchema, Suggestions};
use super::widgets::{act, choice, fail, field, hint, icon_button, method_color, options, tr};
use crate::api::{
    BodyMode, CurlResult, ExecutionResult, FormField, KeyValue, RequestSpec, StoredFile,
};
use crate::backend;
use crate::graphql::{INTROSPECTION, Schema};
use crate::spec;
use crate::store::{Store, Tab, TabId};
use crate::text;

#[derive(Clone, Copy, PartialEq)]
enum Section {
    Params,
    Headers,
    Body,
    Auth,
    Checks,
    Options,
}

const SECTIONS: [(Section, &str); 6] = [
    (Section::Params, "requests.params"),
    (Section::Headers, "requests.headers"),
    (Section::Body, "requests.body"),
    (Section::Auth, "requests.auth"),
    (Section::Checks, "requests.assertions"),
    (Section::Options, "requests.options"),
];

struct PathParam {
    name: String,
    input: Entity<InputState>,
    list: Entity<ListState<Suggestions>>,
    _changes: Subscription,
}

struct TextBody {
    editor: Entity<EditorState>,
    _changes: Subscription,
}

pub struct RequestView {
    tab: TabId,
    section: Section,
    url: Entity<InputState>,
    url_list: Entity<ListState<Suggestions>>,
    path_params: Vec<PathParam>,
    params: Entity<KeyValues>,
    headers: Entity<KeyValues>,
    body: Option<TextBody>,
    variables: Option<TextBody>,
    form: Option<Entity<KeyValues>>,
    auth: Entity<AuthEditor>,
    checks: Entity<Checks>,
    timeout: Entity<InputState>,
    schema: SharedSchema,
    /// Kept while the schema is on the way.
    loading_schema: Option<Task<()>>,
    schema_failed: bool,
    _subscriptions: Vec<Subscription>,
}

fn edit(tab: TabId, cx: &mut App, change: impl FnOnce(&mut RequestSpec)) {
    Store::global(cx).update(cx, |store, cx| store.edit(tab, change, cx));
}

fn text_rows(fields: Vec<FormField>) -> Vec<KeyValue> {
    fields.into_iter().map(KeyValue::from).collect()
}

impl RequestView {
    pub fn new(tab: &Tab, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let id = tab.id;
        let draft = &tab.draft;
        let url = cx.new(|cx| {
            InputState::new(window, cx)
                .default_value(draft.url.clone())
                .placeholder(tr(t!("requests.url_placeholder")))
        });
        let table = |kind, rows: &[KeyValue], window: &mut Window, cx: &mut Context<Self>| {
            let fields: Vec<FormField> = rows.iter().map(FormField::from).collect();
            cx.new(|cx| KeyValues::new(kind, fields, window, cx))
        };
        let params = table(Kind::Params, &draft.params, window, cx);
        let headers = table(Kind::Headers, &draft.headers, window, cx);
        let auth = cx.new(|cx| AuthEditor::new(&draft.auth, Some(id), window, cx));
        let checks = cx.new(|cx| Checks::new(&draft.assertions, window, cx));
        let seconds = f64::from(draft.options.timeout_ms) / 1000.;
        let timeout = cx.new(|cx| {
            InputState::new(window, cx)
                .default_value(seconds.to_string())
                .validate(|text, _| {
                    text.chars()
                        .all(|c| c.is_ascii_digit() || matches!(c, '.' | ','))
                })
        });
        let subscriptions = vec![
            cx.subscribe_in(&url, window, Self::url_event),
            cx.subscribe(&params, move |_, table, _: &RowsChanged, cx| {
                let rows = table.update(cx, |table, cx| table.fields(cx));
                edit(id, cx, |spec| spec.params = text_rows(rows));
            }),
            cx.subscribe(&headers, move |_, table, _: &RowsChanged, cx| {
                let rows = table.update(cx, |table, cx| table.fields(cx));
                edit(id, cx, |spec| spec.headers = text_rows(rows));
            }),
            cx.subscribe(&auth, move |_, editor, _: &AuthChanged, cx| {
                let auth = editor.read(cx).auth(cx);
                edit(id, cx, |spec| spec.auth = auth);
            }),
            cx.subscribe(&checks, move |_, checks, _: &ChecksChanged, cx| {
                let checks = checks.update(cx, |checks, cx| checks.checks(cx));
                edit(id, cx, |spec| spec.assertions = checks);
            }),
            cx.subscribe(&timeout, move |_, input, event: &InputEvent, cx| {
                if matches!(event, InputEvent::Change)
                    && let Some(limit) = timeout_ms(&input.read(cx).value())
                {
                    edit(id, cx, |spec| spec.options.timeout_ms = limit);
                }
            }),
            cx.observe(&Store::global(cx), |_, _, cx| cx.notify()),
        ];
        let mut view = Self {
            tab: id,
            section: Section::Params,
            url_list: Suggestions::attach(&url, false, window, cx),
            url,
            path_params: Vec::new(),
            params,
            headers,
            body: None,
            variables: None,
            form: None,
            auth,
            checks,
            timeout,
            schema: Rc::new(RefCell::new(None)),
            loading_schema: None,
            schema_failed: false,
            _subscriptions: subscriptions,
        };
        view.read_path_params(window, cx);
        view.open_body(window, cx);
        view
    }

    pub fn focus_url(&self, window: &mut Window, cx: &mut Context<Self>) {
        self.url.update(cx, |url, cx| url.focus(window, cx));
    }

    fn draft<'a>(&self, cx: &'a App) -> Option<&'a Tab> {
        Store::get(cx).tab(self.tab)
    }

    // Address

    fn url_event(
        &mut self,
        url: &Entity<InputState>,
        event: &InputEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        match event {
            InputEvent::Change => {
                let value = url.read(cx).value().to_string();
                edit(self.tab, cx, |spec| spec.url = value);
                self.read_path_params(window, cx);
            }
            InputEvent::PressEnter { .. } => self.send(cx),
            _ => {}
        }
    }

    pub fn send(&mut self, cx: &mut Context<Self>) {
        let tab = self.tab;
        Store::global(cx).update(cx, |store, cx| store.send(tab, cx));
    }

    /// Fields for the `:name` parts of the address. Values survive a change of
    /// the address, because the draft keeps them.
    fn read_path_params(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(tab) = self.draft(cx) else {
            return;
        };
        let names = spec::path_param_names(&tab.draft.url);
        if self.path_params.iter().map(|item| &item.name).eq(&names) {
            return;
        }
        let saved = tab.draft.path_params.clone();
        let id = self.tab;
        let mut old = std::mem::take(&mut self.path_params);
        self.path_params = names
            .into_iter()
            .map(|name| {
                if let Some(index) = old.iter().position(|item| item.name == name) {
                    return old.swap_remove(index);
                }
                let value = saved.iter().find(|row| row.key == name);
                let value = value.map(|row| row.value.clone()).unwrap_or_default();
                let input = cx.new(|cx| InputState::new(window, cx).default_value(value));
                PathParam {
                    list: Suggestions::attach(&input, false, window, cx),
                    _changes: cx.subscribe(&input, move |this, _, event, cx| {
                        if matches!(event, InputEvent::Change) {
                            let rows = this.path_values(cx);
                            edit(id, cx, |spec| spec.path_params = rows);
                        }
                    }),
                    name,
                    input,
                }
            })
            .collect();
        cx.notify();
    }

    fn path_values(&self, cx: &Context<Self>) -> Vec<KeyValue> {
        self.path_params
            .iter()
            .map(|item| KeyValue {
                key: item.name.clone(),
                value: item.input.read(cx).value().to_string(),
                enabled: true,
            })
            .collect()
    }

    /// A pasted cURL command replaces the whole request.
    fn paste_curl(tab: TabId, command: &str, window: &mut Window, cx: &mut App) {
        let body = json!({"command": command});
        let call = backend::call(cx, move |client| {
            client.post::<CurlResult>("/api/curl/parse", &body)
        });
        act(call, window, cx, move |result, window, cx| {
            Store::global(cx).update(cx, |store, cx| store.replace_draft(tab, result.spec, cx));
            if result.files_skipped > 0 {
                super::widgets::say(
                    text::count("requests.curl_files", result.files_skipped),
                    window,
                    cx,
                );
            }
        });
    }

    // Body

    fn set_mode(&mut self, mode: BodyMode, window: &mut Window, cx: &mut Context<Self>) {
        edit(self.tab, cx, |spec| {
            if mode != BodyMode::None && spec.method == "GET" {
                spec.method = "POST".into();
            }
            spec.body.mode = mode;
        });
        self.open_body(window, cx);
    }

    fn open_body(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(tab) = self.draft(cx) else {
            return;
        };
        let body = tab.draft.body.clone();
        (self.body, self.variables, self.form) = (None, None, None);
        let id = self.tab;
        let language = match body.mode {
            BodyMode::Json => "json",
            BodyMode::Graphql => "graphql",
            BodyMode::Xml => "html",
            BodyMode::Yaml => "yaml",
            BodyMode::Text => "text",
            BodyMode::Form | BodyMode::Multipart => {
                let kind = if body.mode == BodyMode::Form {
                    Kind::Form
                } else {
                    Kind::Multipart
                };
                let form = cx.new(|cx| KeyValues::new(kind, body.fields, window, cx));
                self._subscriptions.push(cx.subscribe(
                    &form,
                    move |_, form, _: &RowsChanged, cx| {
                        let fields = form.update(cx, |form, cx| form.fields(cx));
                        edit(id, cx, |spec| spec.body.fields = fields);
                    },
                ));
                self.form = Some(form);
                return;
            }
            BodyMode::None | BodyMode::File => return,
        };
        let schema = (body.mode == BodyMode::Graphql).then(|| self.schema.clone());
        self.body = Some(Self::editor(
            body.text,
            language,
            schema,
            window,
            cx,
            move |text, cx| edit(id, cx, |spec| spec.body.text = text),
        ));
        if body.mode == BodyMode::Graphql {
            self.variables = Some(Self::editor(
                body.variables,
                "json",
                None,
                window,
                cx,
                move |text, cx| edit(id, cx, |spec| spec.body.variables = text),
            ));
        }
        cx.notify();
    }

    fn editor(
        text: String,
        language: &'static str,
        schema: Option<SharedSchema>,
        window: &mut Window,
        cx: &mut Context<Self>,
        on_change: impl Fn(String, &mut App) + 'static,
    ) -> TextBody {
        let editor = cx.new(|cx| {
            let mut state = EditorState::new(window, cx)
                .language(language)
                .line_number(true)
                .folding(true)
                .soft_wrap(true)
                .searchable(true)
                .default_value(text);
            suggest::install(&mut state, schema);
            state
        });
        TextBody {
            _changes: cx.subscribe(&editor, move |_, editor, event, cx| {
                if matches!(event, InputEvent::Change) {
                    let text = editor.read(cx).value().to_string();
                    on_change(text, cx);
                }
            }),
            editor,
        }
    }

    fn format(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(body) = &self.body else {
            return;
        };
        let editor = body.editor.clone();
        match text::format_json(&editor.read(cx).value()) {
            Some(text) => {
                editor.update(cx, |editor, cx| {
                    editor.replace_all(text.clone(), window, cx)
                });
                edit(self.tab, cx, |spec| spec.body.text = text);
            }
            None => fail(t!("requests.format_failed"), window, cx),
        }
    }

    fn choose_file(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let tab = self.tab;
        upload(window, cx, move |StoredFile { id, name }, _, cx| {
            edit(tab, cx, |spec| {
                spec.body.file_id = Some(id);
                spec.body.file_name = Some(name);
            });
        });
    }

    fn load_schema(&mut self, cx: &mut Context<Self>) {
        let store = Store::get(cx);
        let Some(tab) = store.tab(self.tab) else {
            return;
        };
        let mut body = store.request_body(tab);
        body["save_history"] = false.into();
        body["spec"]["body"]["text"] = INTROSPECTION.into();
        body["spec"]["body"]["variables"] = "".into();
        body["spec"]["assertions"] = json!([]);
        let call = backend::call(cx, move |client| {
            let answer: ExecutionResult = client.post_slow("/api/execute", &body)?;
            Ok(Schema::parse(&answer.body))
        });
        self.schema_failed = false;
        self.loading_schema = Some(cx.spawn(async move |this, cx| {
            let schema = call.await.ok().flatten();
            let _ = this.update(cx, |this, cx| {
                this.loading_schema = None;
                this.schema_failed = schema.is_none();
                if schema.is_some() {
                    *this.schema.borrow_mut() = schema;
                }
                cx.notify();
            });
        }));
        cx.notify();
    }

    // Drawing

    fn bar(&self, tab: &Tab, cx: &Context<Self>) -> impl IntoElement {
        let id = self.tab;
        let pending = Store::get(cx)
            .answer(id)
            .is_some_and(|item| item.is_pending());
        let empty = tab.draft.url.trim().is_empty();
        let methods = spec::METHODS.map(|method| (method.to_string(), method.into()));
        div()
            .h_flex()
            .gap_2()
            .child(
                div()
                    .font_semibold()
                    .text_color(method_color(&tab.draft.method, cx))
                    .child(choice(
                        "method",
                        t!("requests.method"),
                        methods.into(),
                        &tab.draft.method,
                        move |method, _, cx| edit(id, cx, |spec| spec.method = method),
                    )),
            )
            .child(
                div().flex_1().min_w_0().child(
                    Input::new(&self.url)
                        .id("url")
                        .list(&self.url_list)
                        .aria_label(tr(t!("requests.url")))
                        .on_paste(move |item, window, cx| {
                            let text = item.entries().iter().find_map(|entry| match entry {
                                ClipboardEntry::String(text) => Some(text.text().clone()),
                                _ => None,
                            });
                            let command = text.filter(|text| spec::is_curl(text));
                            if let Some(command) = &command {
                                Self::paste_curl(id, command, window, cx);
                            }
                            command.is_some()
                        }),
                ),
            )
            .child(if pending {
                Button::new("stop")
                    .icon(IconName::Square)
                    .label(tr(t!("requests.stop")))
                    .on_click(move |_, _, cx| {
                        Store::global(cx).update(cx, |store, cx| store.stop(id, cx));
                    })
            } else {
                Button::new("send")
                    .primary()
                    .icon(IconName::Send)
                    .label(tr(t!("requests.send")))
                    .disabled(empty)
                    .on_click(cx.listener(|this, _, _, cx| this.send(cx)))
            })
            .child(
                icon_button("save", IconName::Save, t!("common.save"))
                    .disabled(tab.request_id.is_some() && !tab.is_dirty())
                    .on_click(move |_, window, cx| dialogs::save(id, window, cx)),
            )
            .child(
                icon_button("preview", IconName::Eye, t!("requests.preview"))
                    .disabled(empty)
                    .on_click(move |_, window, cx| dialogs::preview(id, window, cx)),
            )
            .child(
                icon_button("copy-curl", IconName::Terminal, t!("requests.copy_curl"))
                    .disabled(empty)
                    .on_click(move |_, window, cx| {
                        if let Some(tab) = Store::get(cx).tab(id) {
                            let body = Store::get(cx).request_body(tab);
                            dialogs::copy_curl(body, window, cx);
                        }
                    }),
            )
    }

    /// Variables without a value, each with a button that creates it.
    fn missing(&self, tab: &Tab, cx: &Context<Self>) -> Option<impl IntoElement> {
        let store = Store::get(cx);
        let names = store.missing_variables(tab);
        if names.is_empty() || !store.is_loaded() {
            return None;
        }
        let text = t!("requests.missing_variables", names = names.join(", "));
        let buttons = names.into_iter().take(4).map(|name| {
            let label = tr(t!("environments.create_variable", name = name));
            Button::new(gpui_kit::SharedString::from(format!("create-{name}")))
                .xsmall()
                .outline()
                .label(label)
                .on_click(move |_, window, cx| dialogs::create_variable(&name, window, cx))
        });
        Some(
            div()
                .h_flex()
                .flex_wrap()
                .gap_2()
                .text_sm()
                .child(div().text_color(cx.theme().warning).child(tr(text)))
                .children(buttons),
        )
    }

    fn sections(&self, tab: &Tab, cx: &Context<Self>) -> impl IntoElement {
        let draft = &tab.draft;
        let rows = |rows: &[KeyValue]| rows.iter().filter(|row| row.enabled).count();
        let items = SECTIONS.map(|(section, key)| {
            let count = match section {
                Section::Params => rows(&draft.params) + self.path_params.len(),
                Section::Headers => rows(&draft.headers),
                Section::Checks => draft.assertions.iter().filter(|item| item.enabled).count(),
                Section::Body => usize::from(draft.body.mode != BodyMode::None),
                Section::Auth | Section::Options => 0,
            };
            let label = match (section, count) {
                (_, 0) => t!(key).into_owned(),
                (Section::Body, _) => {
                    let mode = t!(format!("requests.body_{}", draft.body.mode.key()));
                    format!("{}: {mode}", t!(key))
                }
                _ => format!("{} {count}", t!(key)),
            };
            TabItem::new().label(label)
        });
        let current = SECTIONS
            .iter()
            .position(|(section, _)| *section == self.section)
            .unwrap_or(0);
        TabBar::new("request-sections")
            .underline()
            .children(items)
            .selected_index(current)
            .on_click(cx.listener(|this, index: &usize, _, cx| {
                this.section = SECTIONS[*index].0;
                cx.notify();
            }))
    }

    fn params_section(&self) -> impl IntoElement {
        div()
            .v_flex()
            .gap_3()
            .when(!self.path_params.is_empty(), |this| {
                this.child(field(
                    t!("requests.path_params"),
                    div()
                        .v_flex()
                        .gap_1()
                        .children(self.path_params.iter().map(|item| {
                            let label = t!("requests.path_param_value", name = item.name);
                            div()
                                .h_flex()
                                .gap_3()
                                .child(
                                    div()
                                        .w(px(140.))
                                        .truncate()
                                        .child(format!(":{}", item.name)),
                                )
                                .child(
                                    div().flex_1().child(
                                        Input::new(&item.input)
                                            .id(gpui_kit::SharedString::from(format!(
                                                "path-{}",
                                                item.name
                                            )))
                                            .small()
                                            .list(&item.list)
                                            .aria_label(tr(label)),
                                    ),
                                )
                        })),
                ))
            })
            .child(self.params.clone())
    }

    fn body_section(&self, tab: &Tab, cx: &Context<Self>) -> impl IntoElement {
        let body = &tab.draft.body;
        let this = cx.entity();
        let modes = choice(
            "body-mode",
            t!("requests.body_mode"),
            options(BodyMode::ALL, "requests.body_", BodyMode::key),
            &body.mode,
            move |mode, window, cx| {
                this.update(cx, |this, cx| this.set_mode(mode, window, cx));
            },
        );
        let editor = |body: &TextBody, label: String| {
            Editor::new(&body.editor)
                .aria_label(label)
                .h(gpui_kit::relative(1.))
        };
        let loaded = self.schema.borrow().is_some();
        div()
            .v_flex()
            .size_full()
            .gap_2()
            .child(
                div()
                    .h_flex()
                    .gap_2()
                    .child(modes)
                    .when(body.mode == BodyMode::Json, |line| {
                        line.child(
                            Button::new("format")
                                .small()
                                .label(tr(t!("requests.format")))
                                .on_click(
                                    cx.listener(|this, _, window, cx| this.format(window, cx)),
                                ),
                        )
                    })
                    .when(body.mode == BodyMode::Graphql, |line| {
                        line.child(
                            Button::new("load-schema")
                                .small()
                                .loading(self.loading_schema.is_some())
                                .disabled(tab.draft.url.trim().is_empty())
                                .label(tr(if loaded {
                                    t!("requests.schema_reload")
                                } else {
                                    t!("requests.schema_load")
                                }))
                                .on_click(cx.listener(|this, _, _, cx| this.load_schema(cx))),
                        )
                        .child(
                            hint(
                                if loaded {
                                    t!("requests.schema_loaded")
                                } else {
                                    t!("requests.schema_help")
                                },
                                cx,
                            )
                            .min_w_0()
                            .truncate(),
                        )
                    }),
            )
            .when(
                self.schema_failed && body.mode == BodyMode::Graphql,
                |this| {
                    this.child(Alert::error(
                        "schema-error",
                        tr(t!("requests.schema_failed")),
                    ))
                },
            )
            .map(|this| match body.mode {
                BodyMode::None => this.child(hint(t!("requests.body_none_text"), cx)),
                BodyMode::File => this.child(
                    div().h_flex().child(
                        Button::new("body-file")
                            .icon(IconName::Paperclip)
                            .label(
                                body.file_name
                                    .as_ref()
                                    .map_or_else(|| tr(t!("requests.choose_file")), tr),
                            )
                            .on_click(cx.listener(|this, _, window, cx| {
                                this.choose_file(window, cx);
                            })),
                    ),
                ),
                BodyMode::Form | BodyMode::Multipart => this.children(self.form.clone()),
                _ => {
                    let name = if body.mode == BodyMode::Graphql {
                        t!("requests.graphql_query")
                    } else {
                        t!("requests.body")
                    };
                    this.children(self.body.as_ref().map(|body| {
                        div()
                            .flex_1()
                            .min_h(px(120.))
                            .child(editor(body, name.into_owned()))
                    }))
                    .children(self.variables.as_ref().map(|variables| {
                        let name = t!("requests.graphql_variables").into_owned();
                        div()
                            .v_flex()
                            .h(px(150.))
                            .flex_none()
                            .gap_1()
                            .child(div().text_sm().font_medium().child(name.clone()))
                            .child(div().flex_1().min_h_0().child(editor(variables, name)))
                    }))
                }
            })
    }

    fn options_section(&self, tab: &Tab, cx: &Context<Self>) -> impl IntoElement {
        let id = self.tab;
        let options = &tab.draft.options;
        let bad_timeout = timeout_ms(&self.timeout.read(cx).value()).is_none();
        div()
            .v_flex()
            .items_start()
            .gap_4()
            .child(field(
                t!("requests.timeout"),
                div()
                    .h_flex()
                    .gap_3()
                    .child(
                        div().w(px(110.)).child(
                            Input::new(&self.timeout)
                                .id("timeout")
                                .small()
                                .aria_label(tr(t!("requests.timeout"))),
                        ),
                    )
                    .child(
                        hint(t!("requests.timeout_range"), cx)
                            .when(bad_timeout, |this| this.text_color(cx.theme().danger)),
                    ),
            ))
            .child(
                Switch::new("follow-redirects")
                    .label(tr(t!("requests.follow_redirects")))
                    .checked(options.follow_redirects)
                    .on_change(move |value: &bool, _, cx| {
                        let value = *value;
                        edit(id, cx, |spec| spec.options.follow_redirects = value);
                    }),
            )
            .child(
                Switch::new("verify-tls")
                    .label(tr(t!("requests.verify_tls")))
                    .checked(options.verify_tls)
                    .on_change(move |value: &bool, _, cx| {
                        let value = *value;
                        edit(id, cx, |spec| spec.options.verify_tls = value);
                    }),
            )
            .when(!options.verify_tls, |this| {
                this.child(Alert::warning("tls-off", tr(t!("requests.verify_tls_off"))))
            })
    }
}

fn timeout_ms(seconds: &str) -> Option<u32> {
    let seconds: f64 = seconds.trim().replace(',', ".").parse().ok()?;
    let ms = (seconds * 1000.).round();
    (100. ..=600_000.).contains(&ms).then_some(ms as u32)
}

impl Render for RequestView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let Some(tab) = self.draft(cx).cloned() else {
            return div().into_any_element();
        };
        let section: AnyElement = match self.section {
            Section::Params => self.params_section().into_any_element(),
            Section::Headers => self.headers.clone().into_any_element(),
            Section::Body => self.body_section(&tab, cx).into_any_element(),
            Section::Auth => self.auth.clone().into_any_element(),
            Section::Checks => self.checks.clone().into_any_element(),
            Section::Options => self.options_section(&tab, cx).into_any_element(),
        };
        div()
            .v_flex()
            .size_full()
            .gap_2()
            .p_3()
            .child(self.bar(&tab, cx))
            .children(self.missing(&tab, cx))
            .child(self.sections(&tab, cx))
            .child(
                div()
                    .id("request-section")
                    .flex_1()
                    .min_h_0()
                    .py_1()
                    .overflow_y_scroll()
                    .child(section),
            )
            .into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::timeout_ms;

    #[test]
    fn the_timeout_is_read_in_seconds() {
        assert_eq!(timeout_ms("0.1"), Some(100));
        assert_eq!(timeout_ms("2,5"), Some(2500));
        assert_eq!(timeout_ms("600"), Some(600_000));
        for wrong in ["", "0", "601", "1.2.3"] {
            assert_eq!(timeout_ms(wrong), None, "{wrong}");
        }
    }
}
