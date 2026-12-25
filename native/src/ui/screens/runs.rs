use gpui_kit::assets::IconName;
use gpui_kit::component::button::{Button, ButtonVariants as _};
use gpui_kit::component::{Disableable as _, StyledExt as _};
use gpui_kit::{
    Context, IntoElement, ParentElement as _, Render, Styled as _, Subscription, Window, div,
};
use rust_i18n::t;

use super::{Loaded, PAGE_SIZE, page, pager, runs_table};
use crate::api::{Page, RunSummary};
use crate::backend;
use crate::store::Store;
use crate::ui::collections::{run_samples, start_run};
use crate::ui::widgets::{choice, empty, hint, tr};

pub struct RunsScreen {
    runs: Loaded<Page<RunSummary>>,
    page: usize,
    /// The collection to run; the first one until the user chooses.
    chosen: Option<String>,
    _store: Subscription,
}

impl RunsScreen {
    pub fn new(cx: &mut Context<Self>) -> Self {
        Self {
            runs: Loaded::new(),
            page: 0,
            chosen: None,
            _store: cx.observe(&Store::global(cx), |_, _, cx| cx.notify()),
        }
    }

    pub fn load(&mut self, cx: &mut Context<Self>) {
        let Some(project) = Store::get(cx).project_id() else {
            return;
        };
        let offset = self.page * PAGE_SIZE;
        let path = format!("/api/projects/{project}/runs?limit={PAGE_SIZE}&offset={offset}");
        let call = backend::call(cx, move |client| client.get(&path));
        self.runs.read(call, |this: &mut Self| &mut this.runs, cx);
    }

    fn turn(&mut self, page: usize, cx: &mut Context<Self>) {
        self.page = page;
        self.load(cx);
    }

    fn start(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let collections: Vec<_> = Store::get(cx)
            .collections()
            .iter()
            .filter(|item| !item.requests.is_empty())
            .map(|item| (item.id.clone(), tr(&item.name)))
            .collect();
        let chosen = self
            .chosen
            .clone()
            .filter(|id| collections.iter().any(|(item, _)| item == id))
            .or_else(|| collections.first().map(|(id, _)| id.clone()));
        let ready = chosen.is_some();
        let this = cx.entity();
        let id = chosen.unwrap_or_default();
        let started = id.clone();
        div()
            .v_flex()
            .gap_2()
            .child(
                div()
                    .h_flex()
                    .gap_2()
                    .children(ready.then(|| {
                        choice(
                            "run-collection",
                            t!("runs.collection"),
                            collections,
                            &id,
                            move |id, _, cx| {
                                this.update(cx, |this, cx| {
                                    this.chosen = Some(id);
                                    cx.notify();
                                });
                            },
                        )
                    }))
                    .child(
                        Button::new("start-run")
                            .primary()
                            .icon(IconName::Play)
                            .label(tr(t!("runs.start_action")))
                            .disabled(!ready)
                            .on_click(move |_, window, cx| start_run(&started, window, cx)),
                    ),
            )
            .child(hint(
                if ready {
                    t!("runs.rule")
                } else {
                    t!("errors.empty_collection")
                },
                cx,
            ))
    }
}

impl Render for RunsScreen {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let this = cx.entity();
        let retry = this.clone();
        let start = self.start(cx).into_any_element();
        let list = self.runs.draw(
            move |_, cx| retry.update(cx, |this, cx| this.load(cx)),
            |runs| {
                if runs.total == 0 {
                    return empty(t!("runs.empty_title"), t!("runs.empty_text"), None, cx)
                        .into_any_element();
                }
                div()
                    .v_flex()
                    .gap_4()
                    .child(runs_table(&runs.items, cx))
                    .child(pager(
                        self.page,
                        runs.total,
                        t!("runs.page"),
                        &this,
                        Self::turn,
                    ))
                    .into_any_element()
            },
        );
        let samples = Button::new("run-samples")
            .icon(IconName::FlaskConical)
            .label(tr(t!("samples.run")))
            .tooltip(tr(t!("samples.hint")))
            .on_click(|_, window, cx| run_samples(window, cx));
        page(
            "runs",
            tr(t!("nav.runs")),
            Some(samples.into_any_element()),
            div().v_flex().gap_5().child(start).child(list),
        )
    }
}
