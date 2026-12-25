use std::collections::HashSet;
use std::time::Duration;

use gpui_kit::assets::IconName;
use gpui_kit::component::alert::Alert;
use gpui_kit::component::button::{Button, ButtonVariants as _};
use gpui_kit::component::progress::Progress;
use gpui_kit::component::{ActiveTheme as _, Disableable as _, Icon, Sizable as _, StyledExt as _};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    App, Context, InteractiveElement as _, IntoElement, ParentElement as _, Render, Role,
    SharedString, StatefulInteractiveElement as _, Styled as _, Task, Window, div,
};
use rust_i18n::t;
use serde_json::{Value, json};

use super::{Loaded, page};
use crate::api::{RunDetail, RunResult, RunStatus};
use crate::backend;
use crate::shell;
use crate::store::{Route, Store};
use crate::text;
use crate::ui::widgets::{
    act, check_results, confirm, hint, method_label, passed_of, run_tag, status_color, tr,
};

const POLL: Duration = Duration::from_millis(600);

/// Follows the run that was opened last, also while another screen is shown.
pub struct RunScreen {
    id: String,
    run: Loaded<RunDetail>,
    /// Results that are not in their default state: failed ones start open.
    toggled: HashSet<String>,
    cancelling: bool,
    following: Task<()>,
}

fn go(route: Route, cx: &mut App) {
    Store::global(cx).update(cx, |store, cx| store.go(route, cx));
}

#[allow(clippy::cast_precision_loss)]
fn done(run: &RunDetail) -> f32 {
    run.results.len() as f32 / run.summary.total.max(1) as f32 * 100.
}

impl RunScreen {
    pub fn new(_: &mut Context<Self>) -> Self {
        Self {
            id: String::new(),
            run: Loaded::new(),
            toggled: HashSet::new(),
            cancelling: false,
            following: Task::ready(()),
        }
    }

    pub fn show(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        if self.id == id && self.run.get().is_some() {
            return;
        }
        self.id = id.into();
        self.run = Loaded::new();
        self.toggled.clear();
        self.cancelling = false;
        self.follow(window, cx);
    }

    pub fn clear(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        *self = Self::new(cx);
        shell::show_progress(None, window);
    }

    fn follow(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let path = format!("/api/runs/{}", self.id);
        self.following = cx.spawn_in(window, async move |this, cx| {
            let mut was_running = false;
            loop {
                let path = path.clone();
                let Ok(call) = this.update(cx, |_, cx| {
                    backend::call(cx, move |client| client.get::<RunDetail>(&path))
                }) else {
                    return;
                };
                let result = call.await;
                let running = this.update_in(cx, |this, window, cx| {
                    let run = result.as_ref().ok();
                    let running = run.is_some_and(|run| run.summary.status == RunStatus::Running);
                    shell::show_progress(run.filter(|_| running).map(done), window);
                    if let Some(run) = run
                        && was_running
                        && !running
                        && !window.is_window_active()
                    {
                        finished(run, cx);
                    }
                    this.run.result = Some(result);
                    cx.notify();
                    running
                });
                if !running.unwrap_or(false) {
                    return;
                }
                was_running = true;
                cx.background_executor().timer(POLL).await;
            }
        });
    }

    fn cancel(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.cancelling = true;
        cx.notify();
        let path = format!("/api/runs/{}/cancel", self.id);
        let call = backend::call(cx, move |client| client.post::<Value>(&path, &json!({})));
        let this = cx.entity();
        cx.spawn_in(window, async move |_, cx| {
            let result = call.await;
            let _ = cx.update(|window, cx| {
                this.update(cx, |this, _| this.cancelling = false);
                if let Err(error) = result {
                    crate::ui::widgets::fail(error, window, cx);
                }
            });
        })
        .detach();
    }

    fn actions(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let run = self.run.get().map(|run| &run.summary);
        let running = run.is_some_and(|run| run.status == RunStatus::Running);
        let finished = run.filter(|_| !running);
        div()
            .h_flex()
            .gap_2()
            .child(
                Button::new("all-runs")
                    .label(tr(t!("dashboard.all_runs")))
                    .on_click(|_, _, cx| go(Route::Runs, cx)),
            )
            .when(running, |this| {
                this.child(
                    Button::new("cancel-run")
                        .danger()
                        .label(tr(t!("runs.cancel")))
                        .disabled(self.cancelling)
                        .on_click(cx.listener(|this, _, window, cx| this.cancel(window, cx))),
                )
            })
            .when_some(finished, |this, run| {
                let (id, name) = (run.id.clone(), run.collection_name.clone());
                this.child(
                    Button::new("delete-run")
                        .label(tr(t!("runs.delete")))
                        .on_click(move |_, window, cx| {
                            let path = format!("/api/runs/{id}");
                            confirm(
                                t!("runs.delete"),
                                t!("runs.delete_text", name = name),
                                t!("common.delete"),
                                window,
                                cx,
                                move |window, cx| {
                                    let path = path.clone();
                                    let call =
                                        backend::call(cx, move |client| client.delete(&path));
                                    act(call, window, cx, |(), _, cx| go(Route::Runs, cx));
                                },
                            );
                        }),
                )
            })
    }

    fn result(&self, index: usize, result: &RunResult, cx: &Context<Self>) -> impl IntoElement {
        let open = result.passed == self.toggled.contains(&result.id);
        let id = result.id.clone();
        let hovered = cx.theme().list_hover;
        let (state, color) = if result.passed {
            (tr(t!("runs.result_passed")), cx.theme().success)
        } else {
            (tr(t!("runs.result_failed")), cx.theme().danger)
        };
        let row = div()
            .id(("result", index))
            .role(Role::Button)
            .aria_label(format!("{state}: {}", result.request_name))
            .aria_expanded(open)
            .tab_index(0)
            .h_flex()
            .gap_3()
            .px_2()
            .py_2()
            .text_sm()
            .cursor_pointer()
            .hover(|style| style.bg(hovered))
            .focus_visible(|style| style.bg(hovered))
            .on_click(cx.listener(move |this, _, _, cx| {
                if !this.toggled.remove(&id) {
                    this.toggled.insert(id.clone());
                }
                cx.notify();
            }))
            .child(
                Icon::new(if open {
                    IconName::ChevronDown
                } else {
                    IconName::ChevronRight
                })
                .xsmall()
                .text_color(cx.theme().muted_foreground),
            )
            .child(
                div()
                    .w(gpui_kit::px(84.))
                    .flex_none()
                    .font_semibold()
                    .text_color(color)
                    .child(state),
            )
            .child(method_label(&result.method, cx))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .truncate()
                    .child(result.request_name.clone()),
            )
            .children(result.status_code.map(|status| {
                div()
                    .text_color(status_color(Some(status), cx))
                    .child(status.to_string())
            }))
            .child(hint(text::duration(result.duration_ms), cx));
        div()
            .v_flex()
            .border_b_1()
            .border_color(cx.theme().border)
            .child(row)
            .when(open, |this| {
                this.child(
                    div()
                        .v_flex()
                        .gap_2()
                        .pl_8()
                        .pr_2()
                        .pb_3()
                        .child(hint(&result.url, cx))
                        .when_some(result.error.as_ref(), |this, error| {
                            this.child(Alert::error(
                                SharedString::from(format!("error-{}", result.id)),
                                error.to_string(),
                            ))
                        })
                        .when(
                            result.error.is_none() && result.assertions.is_empty(),
                            |this| this.child(hint(t!("runs.no_checks"), cx)),
                        )
                        .child(check_results(&result.assertions, cx)),
                )
            })
    }

    fn content(&self, run: &RunDetail, cx: &Context<Self>) -> impl IntoElement {
        let summary = &run.summary;
        let running = summary.status == RunStatus::Running;
        let environment = summary.environment_name.clone();
        div()
            .v_flex()
            .gap_4()
            .child(
                div()
                    .h_flex()
                    .flex_wrap()
                    .gap_4()
                    .text_sm()
                    .child(run_tag(summary.status))
                    .child(passed_of(summary.passed, summary.total))
                    .child(environment.unwrap_or_else(|| t!("environments.none").into_owned()))
                    .when(!running, |this| {
                        this.child(text::duration(summary.duration_ms))
                    })
                    .child(hint(text::date_time(&summary.started_at), cx)),
            )
            .when(running, |this| {
                this.child(
                    Progress::new("run-progress")
                        .value(done(run))
                        .accessibility_label(tr(t!("runs.status_running"))),
                )
            })
            .when(running && run.results.is_empty(), |this| {
                this.child(hint(t!("runs.waiting"), cx))
            })
            .child(
                div().v_flex().children(
                    run.results
                        .iter()
                        .enumerate()
                        .map(|(index, result)| self.result(index, result, cx)),
                ),
            )
    }
}

fn finished(run: &RunDetail, cx: &App) {
    let summary = &run.summary;
    let (passed, total) = (summary.passed, summary.total);
    let text = if summary.status == RunStatus::Passed {
        t!("runs.finished_passed", passed = passed, total = total)
    } else {
        t!("runs.finished_failed", passed = passed, total = total)
    };
    shell::notify("run", summary.collection_name.clone(), tr(text), cx);
}

impl Render for RunScreen {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let title = self
            .run
            .get()
            .map(|run| run.summary.collection_name.clone());
        let title = title.unwrap_or_else(|| t!("nav.runs").into_owned());
        let actions = self.actions(cx).into_any_element();
        let this = cx.entity();
        let content = self.run.draw(
            move |window, cx| this.update(cx, |this, cx| this.follow(window, cx)),
            |run| self.content(run, cx).into_any_element(),
        );
        page("run", title, Some(actions), content)
    }
}
