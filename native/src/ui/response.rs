//! The answer to the request of one tab.

use std::sync::Arc;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use gpui_kit::assets::IconName;
use gpui_kit::base::TestSupportExt as _;
use gpui_kit::component::alert::Alert;
use gpui_kit::component::button::{Button, ButtonVariants as _};
use gpui_kit::component::input::{self, Editor, EditorState, Input, InputEvent, InputState};
use gpui_kit::component::spinner::Spinner;
use gpui_kit::component::tab::{Tab as TabItem, TabBar};
use gpui_kit::component::tag::Tag;
use gpui_kit::component::{ActiveTheme as _, Sizable as _, StyledExt as _};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    AnyElement, App, AppContext as _, Context, Entity, Image, ImageFormat, InteractiveElement as _,
    IntoElement, ObjectFit, ParentElement as _, Render, SharedString,
    StatefulInteractiveElement as _, Styled as _, StyledImage as _, Subscription, Task, Window,
    div, img, px,
};
use rust_i18n::t;
use serde_json::json;

use super::widgets::{
    act, check_results, copy, empty, fact, fail, header_list, hint, icon_button, say, status_color,
    tr,
};
use crate::api::{BodyEncoding, ExecutionResult, Filtered, Truncated};
use crate::backend;
use crate::shell;
use crate::spec;
use crate::store::{Answer, Route, Store, TabId};
use crate::text;

use super::OpenLink;

/// Highlighting a larger text takes too long.
const HIGHLIGHT_LIMIT: usize = 1024 * 1024;

#[derive(Clone, Copy, PartialEq)]
enum Section {
    Body,
    Headers,
    Checks,
}

enum Body {
    Empty,
    Text {
        editor: Entity<EditorState>,
        /// Set when the text is JSON.
        formatted: Option<SharedString>,
    },
    Image(Arc<Image>),
    Binary,
}

pub struct ResponseView {
    tab: TabId,
    revision: u64,
    section: Section,
    raw: bool,
    body: Body,
    filter: Entity<InputState>,
    filtering: bool,
    preparing: Task<()>,
    _subscriptions: [Subscription; 2],
}

fn language(content_type: &str) -> &'static str {
    let is = |part: &str| content_type.contains(part);
    if is("json") {
        "json"
    } else if is("html") || is("xml") {
        "html"
    } else if is("yaml") {
        "yaml"
    } else {
        "text"
    }
}

fn bytes(result: &ExecutionResult) -> Vec<u8> {
    match result.body_encoding {
        BodyEncoding::Text => result.body.clone().into_bytes(),
        BodyEncoding::Base64 => BASE64.decode(&result.body).unwrap_or_default(),
    }
}

/// "https://x.dev/files/report?a=1" with JSON gives "report.json".
fn file_name(result: &ExecutionResult) -> String {
    let address = result.url.split(['?', '#']).next().unwrap_or_default();
    let last = address.rsplit('/').next().unwrap_or_default();
    let is_path = address.matches('/').count() > 2;
    let name: String = last
        .chars()
        .filter(|c| c.is_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .take(100)
        .collect();
    let name = name.trim_matches('.');
    let name = if name.is_empty() || !is_path {
        "response"
    } else {
        name
    };
    if name.contains('.') {
        return name.into();
    }
    let content_type = result.content_type();
    let extension = match content_type.split_once('/') {
        Some((_, "svg+xml")) => "svg",
        Some((_, kind)) if kind.contains("json") => "json",
        Some((_, kind)) if kind.contains("xml") => "xml",
        Some((_, "html")) => "html",
        Some((_, kind)) if kind.contains("yaml") => "yaml",
        Some((_, "jpeg")) => "jpg",
        Some((_, kind @ ("png" | "gif" | "webp" | "pdf" | "zip" | "csv"))) => kind,
        Some(("text", _)) => "txt",
        _ => "bin",
    };
    format!("{name}.{extension}")
}

impl ResponseView {
    pub fn new(tab: TabId, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let filter = cx.new(|cx| InputState::new(window, cx).placeholder("$.items[0].id"));
        let mut view = Self {
            tab,
            revision: 0,
            section: Section::Body,
            raw: false,
            body: Body::Empty,
            _subscriptions: [
                cx.observe_in(&Store::global(cx), window, |this, _, window, cx| {
                    this.read_answer(window, cx);
                    cx.notify();
                }),
                cx.subscribe_in(&filter, window, |this, _, event, window, cx| match event {
                    InputEvent::PressEnter { .. } => this.apply_filter(window, cx),
                    InputEvent::Change if this.filter.read(cx).value().is_empty() => {
                        this.clear_filter(window, cx);
                    }
                    _ => {}
                }),
            ],
            filter,
            filtering: false,
            preparing: Task::ready(()),
        };
        view.read_answer(window, cx);
        view
    }

    fn answer<'a>(&self, cx: &'a App) -> Option<&'a Answer> {
        Store::get(cx).answer(self.tab)
    }

    fn result<'a>(&self, cx: &'a App) -> Option<&'a ExecutionResult> {
        self.answer(cx)?.result.as_ref()
    }

    fn read_answer(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(answer) = self.answer(cx) else {
            return;
        };
        if answer.revision == self.revision {
            return;
        }
        self.revision = answer.revision;
        self.filtering = false;
        self.body = Body::Empty;
        let Some(result) = &answer.result else {
            return;
        };
        if result.body.is_empty() {
            return;
        }
        let content_type = result.content_type().to_string();
        if let Some(format) = ImageFormat::from_mime_type(&content_type) {
            self.body = Body::Image(Arc::new(Image::from_bytes(format, bytes(result))));
            return;
        }
        if result.body_encoding == BodyEncoding::Base64 {
            self.body = Body::Binary;
            return;
        }
        let source = result.body.clone();
        // Servers often send JSON as plain text.
        let may_be_json = source.trim_start().starts_with(['{', '[']);
        self.preparing = cx.spawn_in(window, async move |this, cx| {
            let (source, formatted) = cx
                .background_spawn(async move {
                    let formatted = may_be_json.then(|| text::format_json(&source)).flatten();
                    (source, formatted.map(SharedString::from))
                })
                .await;
            let _ = this.update_in(cx, |this, window, cx| {
                let language = match &formatted {
                    _ if source.len() > HIGHLIGHT_LIMIT => "text",
                    Some(_) => "json",
                    None => language(&content_type),
                };
                let shown = match &formatted {
                    Some(text) if !this.raw => text.clone(),
                    _ => source.into(),
                };
                let editor = cx.new(|cx| {
                    EditorState::new(window, cx)
                        .language(language)
                        .line_number(true)
                        .folding(true)
                        .soft_wrap(true)
                        .searchable(true)
                        .default_value(shown)
                });
                this.body = Body::Text { editor, formatted };
                cx.notify();
            });
        });
    }

    fn show(&self, text: SharedString, window: &mut Window, cx: &mut Context<Self>) {
        if let Body::Text { editor, .. } = &self.body {
            editor.update(cx, |editor, cx| editor.set_value(text, window, cx));
        }
        cx.notify();
    }

    fn set_raw(&mut self, raw: bool, window: &mut Window, cx: &mut Context<Self>) {
        self.raw = raw;
        self.clear_filter(window, cx);
    }

    fn clear_filter(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.filtering = false;
        let text = match (&self.body, self.result(cx)) {
            (
                Body::Text {
                    formatted: Some(text),
                    ..
                },
                _,
            ) if !self.raw => text.clone(),
            (_, Some(result)) => result.body.clone().into(),
            _ => return,
        };
        self.show(text, window, cx);
    }

    fn apply_filter(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let path = self.filter.read(cx).value().trim().to_string();
        let Some(result) = self.result(cx).filter(|_| !path.is_empty()) else {
            return;
        };
        let body = json!({"path": path, "body": result.body});
        let revision = self.revision;
        let call = backend::call(cx, move |client| {
            client.post::<Filtered>("/api/response/filter", &body)
        });
        let this = cx.entity();
        act(call, window, cx, move |filtered, window, cx| {
            this.update(cx, |this, cx| {
                if this.revision != revision {
                    return;
                }
                match filtered.result {
                    Some(result) => {
                        this.filtering = true;
                        let result = text::format_json(&result).unwrap_or(result);
                        this.show(result.into(), window, cx);
                    }
                    None => fail(t!("response.filter_empty"), window, cx),
                }
            });
        });
    }

    fn download(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(result) = self.result(cx) else {
            return;
        };
        let (name, content) = (file_name(result), bytes(result));
        let chosen = shell::choose_save_path(&name, cx);
        cx.spawn_in(window, async move |_, cx| {
            let Some(path) = chosen.await else {
                return;
            };
            let target = path.clone();
            let written = cx
                .background_spawn(async move { std::fs::write(target, content) })
                .await;
            let _ = cx.update(|window, cx| match written {
                Ok(()) => say(t!("response.saved", path = path.display()), window, cx),
                Err(error) => fail(t!("error.file", reason = error), window, cx),
            });
        })
        .detach();
    }

    /// Opens the address in a new tab. Only the same server may get the
    /// headers and the authorization of this request.
    fn open_link(tab: TabId, link: &str, cx: &mut App) {
        Store::global(cx).update(cx, |store, cx| {
            let Some(source) = store.tab(tab) else {
                return;
            };
            let answered = store
                .answer(tab)
                .and_then(|answer| answer.result.as_ref())
                .map(|result| result.url.as_str());
            let mut draft = crate::api::RequestSpec {
                url: link.into(),
                ..Default::default()
            };
            let mut collection = None;
            if spec::same_server(link, answered.unwrap_or_default()) {
                draft.auth = source.draft.auth.clone();
                draft.headers = source.draft.headers.clone();
                draft.options = source.draft.options.clone();
                collection = source.collection_id.clone();
            } else {
                draft.auth = crate::api::RequestAuth::empty(crate::api::AuthType::None);
            }
            store.new_draft(spec::name_from_url(link), collection, draft, cx);
        });
    }

    fn open_link_at_cursor(&mut self, _: &OpenLink, _: &mut Window, cx: &mut Context<Self>) {
        if let Body::Text { editor, .. } = &self.body {
            let state = editor.read(cx);
            let offset = state.context_menu_offset().unwrap_or(state.cursor());
            let text = state.value();
            if let Some(link) = spec::link_at(&text, offset) {
                Self::open_link(self.tab, link, cx);
            }
        }
    }

    // Drawing

    fn summary(&self, result: &ExecutionResult, cx: &Context<Self>) -> impl IntoElement {
        let color = status_color(Some(result.status_code), cx);
        let passed = result
            .assertions
            .iter()
            .filter(|check| check.passed)
            .count();
        let previous = self.answer(cx).and_then(|answer| answer.previous.clone());
        let compare = result.history_id.clone().zip(previous);
        div()
            .h_flex()
            .flex_wrap()
            .gap_4()
            .child(
                div()
                    .id("status")
                    .test_support()
                    .font_semibold()
                    .text_color(color)
                    .child(format!("{} {}", result.status_code, result.reason)),
            )
            .child(fact(
                t!("response.time"),
                text::duration(result.duration_ms),
                cx,
            ))
            .child(fact(t!("response.size"), text::size(result.size), cx))
            .when(!result.assertions.is_empty(), |line| {
                let total = result.assertions.len();
                let text = t!("response.checks_value", passed = passed, total = total);
                let tag = if passed == total {
                    Tag::success()
                } else {
                    Tag::danger()
                };
                line.child(
                    tag.outline()
                        .small()
                        .child(format!("{}: {text}", t!("response.checks"))),
                )
            })
            .when_some(compare, |line, (current, previous)| {
                line.child(
                    Button::new("compare")
                        .link()
                        .small()
                        .label(tr(t!("response.compare")))
                        .on_click(move |_, _, cx| {
                            let route = Route::Compare(previous.clone(), current.clone());
                            Store::global(cx).update(cx, |store, cx| store.go(route, cx));
                        }),
                )
            })
    }

    fn tools(&self, cx: &Context<Self>) -> impl IntoElement {
        let (editor, is_json) = match &self.body {
            Body::Text { editor, formatted } => (Some(editor.clone()), formatted.is_some()),
            _ => (None, false),
        };
        div()
            .h_flex()
            .gap_1()
            .when(is_json, |line| {
                line.child(
                    TabBar::new("response-view")
                        .segmented()
                        .small()
                        .children([
                            TabItem::new().label(tr(t!("response.formatted"))),
                            TabItem::new().label(tr(t!("response.raw"))),
                        ])
                        .selected_index(usize::from(self.raw))
                        .on_click(cx.listener(|this, index: &usize, window, cx| {
                            this.set_raw(*index == 1, window, cx);
                        })),
                )
                .child(
                    div().w(px(190.)).child(
                        Input::new(&self.filter)
                            .id("filter")
                            .small()
                            .cleanable(true)
                            .prefix(
                                gpui_kit::component::Icon::new(IconName::Funnel)
                                    .small()
                                    .text_color(cx.theme().muted_foreground),
                            )
                            .aria_label(tr(t!("response.filter"))),
                    ),
                )
            })
            .child(div().flex_1())
            .when_some(editor, |line, editor| {
                let shown = editor.clone();
                line.child(
                    icon_button("find", IconName::Search, t!("response.search")).on_click(
                        move |_, window, cx| {
                            editor.update(cx, |editor, cx| {
                                editor.focus(window, cx);
                                editor.open_search(false, cx);
                            });
                        },
                    ),
                )
                .child(
                    icon_button("copy-body", IconName::Copy, t!("common.copy")).on_click(
                        move |_, window, cx| {
                            let text = shown.read(cx).value();
                            copy(text, window, cx);
                        },
                    ),
                )
            })
            .child(
                icon_button("download", IconName::Download, t!("response.download"))
                    .on_click(cx.listener(|this, _, window, cx| this.download(window, cx))),
            )
    }

    fn body(&self, result: &ExecutionResult, cx: &Context<Self>) -> AnyElement {
        if result.body.is_empty() {
            return hint(t!("response.empty_body"), cx).p_3().into_any_element();
        }
        let content = match &self.body {
            Body::Empty => div().p_3().child(Spinner::new()).into_any_element(),
            Body::Binary => hint(t!("response.binary"), cx).p_3().into_any_element(),
            Body::Image(image) => div()
                .id("image")
                .size_full()
                .overflow_scroll()
                .p_3()
                .child(
                    img(image.clone())
                        .max_w_full()
                        .object_fit(ObjectFit::ScaleDown),
                )
                .into_any_element(),
            Body::Text { editor, .. } => {
                let state = editor.clone();
                Editor::new(editor)
                    .readonly(true)
                    .bordered(false)
                    .aria_label(tr(t!("response.body")))
                    .h(gpui_kit::relative(1.))
                    .context_menu(move |menu, _, cx| {
                        let state = state.read(cx);
                        let offset = state.context_menu_offset().unwrap_or(state.cursor());
                        let has_link = spec::link_at(&state.value(), offset).is_some();
                        let menu = menu
                            .menu(tr(t!("common.copy")), Box::new(input::Copy))
                            .menu(tr(t!("common.select_all")), Box::new(input::SelectAll));
                        if has_link {
                            menu.separator()
                                .menu(tr(t!("response.open_link")), Box::new(OpenLink))
                        } else {
                            menu
                        }
                    })
                    .into_any_element()
            }
        };
        div()
            .v_flex()
            .size_full()
            .gap_2()
            .child(self.tools(cx))
            .children(result.truncated.map(|reason| {
                let text = match reason {
                    Truncated::Size => t!("response.truncated_size"),
                    Truncated::Timeout => t!("response.truncated_timeout"),
                };
                Alert::warning("truncated", tr(text))
            }))
            .child(div().flex_1().min_h_0().child(content))
            .into_any_element()
    }

    fn answered(&self, result: &ExecutionResult, cx: &Context<Self>) -> AnyElement {
        let sections = [
            (Section::Body, tr(t!("response.body"))),
            (
                Section::Headers,
                tr(format!(
                    "{} {}",
                    t!("response.headers"),
                    result.headers.len()
                )),
            ),
            (
                Section::Checks,
                tr(format!(
                    "{} {}",
                    t!("response.checks"),
                    result.assertions.len()
                )),
            ),
        ];
        let current = sections
            .iter()
            .position(|(section, _)| *section == self.section)
            .unwrap_or(0);
        let scrolled = |id: &'static str, content: AnyElement| {
            div()
                .id(id)
                .size_full()
                .overflow_y_scroll()
                .child(content)
                .into_any_element()
        };
        let content = match self.section {
            Section::Body => self.body(result, cx),
            Section::Headers => scrolled(
                "response-headers",
                header_list(&result.headers, cx).into_any_element(),
            ),
            Section::Checks if result.assertions.is_empty() => {
                hint(t!("response.no_checks"), cx).p_3().into_any_element()
            }
            Section::Checks => scrolled(
                "response-checks",
                check_results(&result.assertions, cx).into_any_element(),
            ),
        };
        div()
            .v_flex()
            .size_full()
            .gap_2()
            .child(self.summary(result, cx))
            .child(
                TabBar::new("response-sections")
                    .underline()
                    .children(
                        sections
                            .iter()
                            .map(|(_, label)| TabItem::new().label(label.clone())),
                    )
                    .selected_index(current)
                    .on_click(cx.listener(|this, index: &usize, _, cx| {
                        this.section = [Section::Body, Section::Headers, Section::Checks][*index];
                        cx.notify();
                    })),
            )
            .child(div().flex_1().min_h_0().child(content))
            .into_any_element()
    }
}

impl Render for ResponseView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let answer = self.answer(cx);
        let error = |text: String| {
            Alert::error("response-error", text)
                .title(tr(t!("response.failed")))
                .into_any_element()
        };
        let content = match answer {
            Some(answer) if answer.is_pending() => div()
                .id("pending")
                .h_flex()
                .gap_3()
                .child(Spinner::new())
                .child(hint(t!("response.pending"), cx))
                .into_any_element(),
            Some(answer) => match (&answer.error, &answer.result) {
                (Some(reason), _) => error(reason.to_string()),
                (None, Some(result)) => match &result.error {
                    Some(reason) => div()
                        .v_flex()
                        .gap_3()
                        .child(error(reason.to_string()))
                        .child(fact(
                            t!("response.time"),
                            text::duration(result.duration_ms),
                            cx,
                        ))
                        .into_any_element(),
                    None => self.answered(result, cx),
                },
                (None, None) => empty(t!("response.empty"), t!("response.shortcut"), None, cx)
                    .into_any_element(),
            },
            None => {
                empty(t!("response.empty"), t!("response.shortcut"), None, cx).into_any_element()
            }
        };
        div()
            .size_full()
            .p_3()
            .on_action(cx.listener(Self::open_link_at_cursor))
            .child(content)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn result(url: &str, content_type: &str) -> ExecutionResult {
        serde_json::from_value(json!({
            "url": url, "status_code": 200, "reason": "OK",
            "headers": [["Content-Type", content_type]],
            "body": "aGk=", "body_encoding": "base64", "truncated": null,
            "size": 2, "duration_ms": 1.0, "error": null, "history_id": null
        }))
        .unwrap()
    }

    #[test]
    fn the_file_is_named_after_the_address_and_type() {
        let name = |url, kind| file_name(&result(url, kind));
        assert_eq!(
            name("https://x.dev/a/report?b=1", "application/json"),
            "report.json"
        );
        assert_eq!(name("https://x.dev/photo.png", "image/png"), "photo.png");
        assert_eq!(
            name("https://x.dev", "text/plain; charset=utf-8"),
            "response.txt"
        );
        assert_eq!(name("https://x.dev/", ""), "response.bin");
        assert_eq!(name("https://x.dev/..", "text/csv"), "response.csv");
    }

    #[test]
    fn a_binary_body_is_decoded() {
        assert_eq!(bytes(&result("https://x.dev", "")), b"hi");
    }
}
