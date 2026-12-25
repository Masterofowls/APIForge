use std::path::{Path, PathBuf};

use gpui_kit::component::button::Button;
use gpui_kit::component::input::{InputEvent, Textarea, TextareaState};
use gpui_kit::component::notification::Notification;
use gpui_kit::component::{Disableable as _, StyledExt as _, WindowExt as _};
use gpui_kit::{
    App, AppContext as _, Context, Entity, IntoElement, ParentElement as _, Render, Styled as _,
    Subscription, Window, div,
};
use rust_i18n::t;
use serde_json::{Value, json};

use crate::api::{CurlResult, ImportResult, Project};
use crate::backend::{self, ApiError, Client};
use crate::shell;
use crate::spec;
use crate::store::Store;
use crate::text;
use crate::ui::widgets::{act, dialog_buttons, hint, open_dialog, say, tr};

/// What the import of one file or text has done.
struct Report {
    text: String,
    kind: ReportKind,
    environment: Option<String>,
    project: Option<String>,
}

#[derive(Clone, Copy, PartialEq, PartialOrd)]
enum ReportKind {
    Done,
    /// Something was left out.
    Partial,
    Failed,
}

fn describe(result: &ImportResult) -> String {
    let environment = result.environment_name.as_deref();
    let Some(collection) = &result.collection_name else {
        return t!(
            "collections.import_environment_done",
            name = environment.unwrap_or_default()
        )
        .into_owned();
    };
    let mut lines = vec![
        t!("collections.import_done", name = collection).into_owned(),
        text::count("collections.import_requests", result.requests),
    ];
    if let Some(name) = environment {
        lines.push(t!("collections.import_environment", name = name).into_owned());
    }
    if !result.warnings.is_empty() {
        lines.push(t!("collections.import_warnings").into_owned());
    }
    for warning in &result.warnings {
        let key = format!("collections.warning_{}", warning.code);
        lines.push(t!(key, count = warning.count).into_owned());
    }
    lines.join("\n")
}

fn import_source(client: &Client, project: &str, source: &Value) -> Result<Report, ApiError> {
    let result: ImportResult =
        client.post_slow(&format!("/api/projects/{project}/import"), source)?;
    Ok(Report {
        text: describe(&result),
        kind: if result.warnings.is_empty() {
            ReportKind::Done
        } else {
            ReportKind::Partial
        },
        environment: result
            .environment_id
            .filter(|_| result.collection_name.is_some()),
        project: None,
    })
}

fn import_file(client: &Client, project: &str, path: &Path) -> Result<Report, ApiError> {
    let extension = path.extension().unwrap_or_default().to_string_lossy();
    match extension.to_lowercase().as_str() {
        "apiforge" | "zip" => {
            let projects: Vec<Project> = client.upload("/api/backup/restore", path)?;
            let names: Vec<_> = projects.iter().map(|item| item.name.as_str()).collect();
            Ok(Report {
                text: t!("backup.restored", names = names.join(", ")).into_owned(),
                kind: ReportKind::Done,
                environment: None,
                project: projects.into_iter().next().map(|item| item.id),
            })
        }
        "json" | "yaml" | "yml" => {
            let content = String::from_utf8_lossy(&std::fs::read(path)?).into_owned();
            import_source(client, project, &json!({"content": content}))
        }
        _ => Ok(failed(
            t!("import.unsupported", name = file_name(path)).into_owned(),
        )),
    }
}

fn failed(text: String) -> Report {
    Report {
        text,
        kind: ReportKind::Failed,
        environment: None,
        project: None,
    }
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

fn finish(reports: Vec<Report>, window: &mut Window, cx: &mut App) {
    let project = reports.iter().find_map(|report| report.project.clone());
    let environment = reports.iter().find_map(|report| report.environment.clone());
    Store::global(cx).update(cx, |store, cx| {
        if environment.is_some() {
            store.select_environment(environment, cx);
        }
        if project.is_some() {
            store.load_projects(project, cx);
        } else {
            store.refresh(cx);
        }
    });
    let kind = reports
        .iter()
        .map(|report| report.kind)
        .fold(
            ReportKind::Done,
            |left, right| {
                if right > left { right } else { left }
            },
        );
    let texts: Vec<_> = reports.into_iter().map(|report| report.text).collect();
    let text = texts.join("\n\n");
    let note = match kind {
        ReportKind::Done => Notification::success(text),
        ReportKind::Partial => Notification::info(text).autohide(false),
        ReportKind::Failed => Notification::error(text).autohide(false),
    };
    window.push_notification(note, cx);
}

/// Imports Postman and OpenAPI files into the project and restores backups next to it.
pub fn files(paths: Vec<PathBuf>, window: &mut Window, cx: &mut App) {
    let Some(project) = Store::get(cx).project_id().map(str::to_string) else {
        return;
    };
    let call = backend::call(cx, move |client| {
        // One by one, so that collections keep the order of the files.
        let import = |path: &PathBuf| {
            import_file(client, &project, path)
                .unwrap_or_else(|error| failed(format!("{}: {error}", file_name(path))))
        };
        Ok(paths.iter().map(import).collect::<Vec<_>>())
    });
    act(call, window, cx, finish);
}

struct ImportDialog {
    text: Entity<TextareaState>,
    pending: bool,
    _changes: Subscription,
}

pub fn open(window: &mut Window, cx: &mut App) {
    let text = cx.new(|cx| {
        TextareaState::new(window, cx)
            .auto_grow(6, 14)
            .placeholder("curl https://api.example.com/orders")
    });
    let view = cx.new(|cx| ImportDialog {
        pending: false,
        _changes: cx.subscribe(&text, |_, _, event, cx| {
            if matches!(event, InputEvent::Change) {
                cx.notify();
            }
        }),
        text: text.clone(),
    });
    open_dialog(t!("collections.import"), 600., view, window, cx);
    text.update(cx, |text, cx| text.focus(window, cx));
}

impl ImportDialog {
    fn submit(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        enum Done {
            Request(Box<CurlResult>),
            Document(Report),
        }

        let source = self.text.read(cx).value().trim().to_string();
        let Some(project) = Store::get(cx).project_id().map(str::to_string) else {
            return;
        };
        if self.pending || source.is_empty() {
            return;
        }
        let call = backend::call(cx, move |client| {
            if spec::is_curl(&source) {
                let body = json!({"command": source});
                let result = client.post("/api/curl/parse", &body)?;
                return Ok(Done::Request(Box::new(result)));
            }
            let key = if spec::is_link(&source) {
                "url"
            } else {
                "content"
            };
            import_source(client, &project, &json!({key: source})).map(Done::Document)
        });
        self.pending = true;
        cx.notify();
        cx.spawn_in(window, async move |this, cx| {
            let result = call.await;
            let _ = this.update_in(cx, |this, window, cx| match result {
                Ok(Done::Request(result)) => {
                    window.close_dialog(cx);
                    let result = *result;
                    let name = spec::name_from_url(&result.spec.url);
                    Store::global(cx)
                        .update(cx, |store, cx| store.new_draft(name, None, result.spec, cx));
                    if result.files_skipped > 0 {
                        let text = text::count("requests.curl_files", result.files_skipped);
                        say(text, window, cx);
                    }
                }
                Ok(Done::Document(report)) => {
                    window.close_dialog(cx);
                    finish(vec![report], window, cx);
                }
                Err(error) => {
                    this.pending = false;
                    cx.notify();
                    crate::ui::widgets::fail(error, window, cx);
                }
            });
        })
        .detach();
    }
}

impl Render for ImportDialog {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let ready = !self.text.read(cx).value().trim().is_empty();
        let this = cx.entity();
        div()
            .v_flex()
            .gap_4()
            .child(hint(t!("collections.import_text"), cx))
            .child(Textarea::new(&self.text).aria_label(tr(t!("collections.import_field"))))
            .child(
                div()
                    .h_flex()
                    .justify_between()
                    .child(
                        Button::new("import-files")
                            .label(tr(t!("collections.import_files")))
                            .disabled(self.pending)
                            .on_click(|_, window, cx| {
                                window.close_dialog(cx);
                                // They arrive as opened files, like the dropped ones.
                                shell::choose_files(cx);
                            }),
                    )
                    .child(dialog_buttons(
                        t!("collections.import_short"),
                        ready,
                        self.pending,
                        move |window, cx| this.update(cx, |this, cx| this.submit(window, cx)),
                    )),
            )
    }
}
