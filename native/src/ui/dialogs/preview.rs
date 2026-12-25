use gpui_kit::component::alert::Alert;
use gpui_kit::component::button::{Button, ButtonVariants as _};
use gpui_kit::component::input::{Editor, EditorState};
use gpui_kit::component::spinner::Spinner;
use gpui_kit::component::switch::Switch;
use gpui_kit::component::tab::{Tab as TabItem, TabBar};
use gpui_kit::component::{StyledExt as _, WindowExt as _};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    App, AppContext as _, Context, Entity, IntoElement, ParentElement as _, Render, Styled as _,
    Task, Window, div, px,
};
use rust_i18n::t;
use serde_json::Value;

use crate::api::Preview;
use crate::backend::{self, ApiError};
use crate::store::{Store, TabId};
use crate::ui::widgets::{act, copy, hint, open_dialog, say, tr};

/// The formats, each with its highlighting.
const VIEWS: [(&str, &str); 5] = [
    ("request", "text"),
    ("curl", "bash"),
    ("powershell", "text"),
    ("python", "python"),
    ("javascript", "javascript"),
];

/// Secrets stay hidden in the copied command; the preview can show them.
pub fn copy_curl(body: Value, window: &mut Window, cx: &mut App) {
    let call = load(body, false, cx);
    act(call, window, cx, |preview, window, cx| {
        if preview.has_secrets {
            cx.write_to_clipboard(gpui_kit::ClipboardItem::new_string(preview.code.curl));
            say(t!("requests.copied_masked"), window, cx);
        } else {
            copy(preview.code.curl, window, cx);
        }
    });
}

fn load(mut body: Value, show_secrets: bool, cx: &App) -> Task<Result<Preview, ApiError>> {
    body["show_secrets"] = show_secrets.into();
    if let Some(body) = body.as_object_mut() {
        body.remove("request_name");
    }
    backend::call(cx, move |client| client.post("/api/preview", &body))
}

struct PreviewDialog {
    body: Value,
    view: usize,
    show_secrets: bool,
    preview: Option<Result<Preview, ApiError>>,
    editor: Entity<EditorState>,
    loading: Task<()>,
}

pub fn open(id: TabId, window: &mut Window, cx: &mut App) {
    let store = Store::get(cx);
    let Some(tab) = store.tab(id) else {
        return;
    };
    let body = store.request_body(tab);
    let view = cx.new(|cx| {
        let mut view = PreviewDialog {
            body,
            view: 0,
            show_secrets: false,
            preview: None,
            editor: cx.new(|cx| EditorState::new(window, cx)),
            loading: Task::ready(()),
        };
        view.load(window, cx);
        view
    });
    open_dialog(t!("requests.preview"), 760., view, window, cx);
}

/// The request as it goes over the network.
fn request_text(preview: &Preview) -> String {
    let mut text = format!("{} {}\n", preview.method, preview.url);
    for (name, value) in &preview.headers {
        text.push_str(&format!("{name}: {value}\n"));
    }
    if let Some(parts) = &preview.parts {
        text.push('\n');
        for part in parts {
            let value = match (&part.file, &part.value) {
                (Some(file), _) => format!("@{file}"),
                (None, value) => value.clone().unwrap_or_default(),
            };
            text.push_str(&format!("{}: {value}\n", part.name));
        }
    } else if let Some(body) = &preview.body {
        text.push_str(&format!("\n{body}"));
    } else if let Some(file) = &preview.file {
        text.push_str(&format!("\n@{file}"));
    }
    text
}

impl PreviewDialog {
    fn load(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let call = load(self.body.clone(), self.show_secrets, cx);
        self.loading = cx.spawn_in(window, async move |this, cx| {
            let result = call.await;
            let _ = this.update_in(cx, |this, window, cx| {
                this.preview = Some(result);
                this.show(window, cx);
            });
        });
    }

    fn show(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(Ok(preview)) = &self.preview {
            let (name, language) = VIEWS[self.view];
            let text = match name {
                "curl" => preview.code.curl.clone(),
                "powershell" => preview.code.powershell.clone(),
                "python" => preview.code.python.clone(),
                "javascript" => preview.code.javascript.clone(),
                _ => request_text(preview),
            };
            self.editor = cx.new(|cx| {
                EditorState::new(window, cx)
                    .language(language)
                    .soft_wrap(true)
                    .default_value(text)
            });
        }
        cx.notify();
    }
}

impl Render for PreviewDialog {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let warnings = |preview: &Preview| {
            let missing = preview.missing_variables.join(", ");
            let cyclic = preview.cyclic_variables.join(", ");
            div()
                .v_flex()
                .gap_2()
                .when(!missing.is_empty(), |this| {
                    let text = t!("requests.missing_variables", names = missing);
                    this.child(Alert::warning("missing", tr(text)))
                })
                .when(!cyclic.is_empty(), |this| {
                    let text = t!("errors.cyclic_variables", names = cyclic);
                    this.child(Alert::error("cyclic", tr(text)))
                })
        };
        let mut has_secrets = false;
        let content = match &self.preview {
            None => div().p_4().child(Spinner::new()).into_any_element(),
            Some(Err(error)) => Alert::error("preview-error", error.to_string()).into_any_element(),
            Some(Ok(preview)) => {
                has_secrets = preview.has_secrets;
                div()
                    .v_flex()
                    .gap_2()
                    .child(warnings(preview))
                    .child(
                        div().h(px(340.)).child(
                            Editor::new(&self.editor)
                                .readonly(true)
                                .aria_label(tr(t!("requests.preview")))
                                .h(gpui_kit::relative(1.)),
                        ),
                    )
                    .when(preview.truncated, |this| {
                        this.child(hint(t!("requests.preview_truncated"), cx))
                    })
                    .into_any_element()
            }
        };
        div()
            .v_flex()
            .gap_3()
            .child(
                TabBar::new("preview-view")
                    .segmented()
                    .children(VIEWS.map(|(name, _)| {
                        TabItem::new().label(tr(t!(format!("requests.preview_{name}"))))
                    }))
                    .selected_index(self.view)
                    .on_click(cx.listener(|this, index: &usize, window, cx| {
                        this.view = *index;
                        this.show(window, cx);
                    })),
            )
            .child(content)
            .child(
                div()
                    .h_flex()
                    .gap_2()
                    .when(has_secrets, |line| {
                        line.child(
                            Switch::new("show-secrets")
                                .label(tr(t!("requests.show_secrets")))
                                .checked(self.show_secrets)
                                .on_change(cx.listener(|this, value: &bool, window, cx| {
                                    this.show_secrets = *value;
                                    this.load(window, cx);
                                    cx.notify();
                                })),
                        )
                    })
                    .child(div().flex_1())
                    .child(
                        Button::new("close")
                            .label(tr(t!("common.close")))
                            .on_click(|_, window, cx| window.close_dialog(cx)),
                    )
                    .child(
                        Button::new("copy")
                            .primary()
                            .label(tr(t!("common.copy")))
                            .on_click(cx.listener(|this, _, window, cx| {
                                let text = this.editor.read(cx).value();
                                copy(text, window, cx);
                            })),
                    ),
            )
    }
}
