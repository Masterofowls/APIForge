mod compare;
mod dashboard;
mod environments;
mod history;
mod requests;
mod run;
mod runs;
mod settings;

pub use compare::CompareScreen;
pub use dashboard::DashboardScreen;
pub use environments::EnvironmentsScreen;
pub use history::HistoryScreen;
pub use requests::RequestsScreen;
pub use run::RunScreen;
pub use runs::RunsScreen;
pub use settings::SettingsScreen;

use gpui_kit::component::alert::Alert;
use gpui_kit::component::button::Button;
use gpui_kit::component::pagination::Pagination;
use gpui_kit::component::spinner::Spinner;
use gpui_kit::component::{ActiveTheme as _, StyledExt as _};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    AnyElement, App, Context, Div, Entity, InteractiveElement as _, IntoElement,
    ParentElement as _, Role, SharedString, Stateful, StatefulInteractiveElement as _, Styled as _,
    Task, Window, div, px,
};
use rust_i18n::t;

use super::widgets::tr;
use crate::api::RunSummary;
use crate::backend::ApiError;
use crate::store::{Route, Store};
use crate::text;

/// Rows on one page of a list.
const PAGE_SIZE: usize = 50;

/// What a screen has read from the backend. While it is read again, the old
/// content stays.
pub struct Loaded<T> {
    result: Option<Result<T, ApiError>>,
    reading: Task<()>,
}

impl<T: 'static> Loaded<T> {
    fn new() -> Self {
        Self {
            result: None,
            reading: Task::ready(()),
        }
    }

    fn get(&self) -> Option<&T> {
        self.result.as_ref()?.as_ref().ok()
    }

    /// `field` finds this value in the screen again when the answer comes.
    fn read<V: 'static>(
        &mut self,
        call: Task<Result<T, ApiError>>,
        field: fn(&mut V) -> &mut Self,
        cx: &mut Context<V>,
    ) {
        self.reading = cx.spawn(async move |this, cx| {
            let result = call.await;
            let _ = this.update(cx, |this, cx| {
                field(this).result = Some(result);
                cx.notify();
            });
        });
    }

    /// The content, or a spinner, or the error with a button to try again.
    fn draw(
        &self,
        retry: impl Fn(&mut Window, &mut App) + 'static,
        content: impl FnOnce(&T) -> AnyElement,
    ) -> AnyElement {
        match &self.result {
            None => div().p_4().child(Spinner::new()).into_any_element(),
            Some(Err(error)) => div()
                .v_flex()
                .items_start()
                .gap_3()
                .child(Alert::error("load-error", error.to_string()))
                .child(
                    Button::new("retry")
                        .label(tr(t!("common.retry")))
                        .on_click(move |_, window, cx| retry(window, cx)),
                )
                .into_any_element(),
            Some(Ok(value)) => content(value),
        }
    }
}

/// The common layout of a screen: a heading with actions and a scrolling column.
fn page(
    id: &'static str,
    title: impl Into<SharedString>,
    actions: Option<AnyElement>,
    content: impl IntoElement,
) -> impl IntoElement {
    let title = title.into();
    div().id(id).size_full().overflow_y_scroll().child(
        div()
            .v_flex()
            .px_6()
            .py_5()
            .gap_5()
            .child(
                div()
                    .h_flex()
                    .flex_wrap()
                    .gap_3()
                    .child(
                        div()
                            .id("title")
                            .role(Role::Heading)
                            .aria_label(title.clone())
                            .flex_1()
                            .min_w(px(160.))
                            .text_2xl()
                            .font_semibold()
                            .truncate()
                            .child(title),
                    )
                    .children(actions),
            )
            .child(content),
    )
}

/// A named block inside a page.
fn section(title: impl Into<SharedString>, content: impl IntoElement) -> Div {
    div()
        .v_flex()
        .gap_3()
        .child(div().font_medium().child(title.into()))
        .child(content)
}

// Tables

/// `None` takes the space that is left.
type Width = Option<f32>;

fn cell(width: Width) -> Div {
    let cell = div().min_w_0().truncate();
    match width {
        Some(width) => cell.w(px(width)).flex_none(),
        None => cell.flex_1(),
    }
}

fn table_head(columns: &[(SharedString, Width)], cx: &App) -> impl IntoElement {
    div()
        .h_flex()
        .gap_3()
        .px_2()
        .py_1p5()
        .border_b_1()
        .border_color(cx.theme().border)
        .text_sm()
        .text_color(cx.theme().muted_foreground)
        .children(
            columns
                .iter()
                .map(|(name, width)| cell(*width).child(name.clone())),
        )
}

fn table_row(id: impl Into<gpui_kit::ElementId>, cx: &App) -> Stateful<Div> {
    let hovered = cx.theme().list_hover;
    div()
        .id(id)
        .role(Role::Row)
        .h_flex()
        .gap_3()
        .px_2()
        .py_1p5()
        .border_b_1()
        .border_color(cx.theme().border)
        .text_sm()
        .hover(|style| style.bg(hovered))
}

/// Buttons under a list that does not fit one page. Pages count from 0.
fn pager<V: 'static>(
    page: usize,
    total: usize,
    label: impl std::fmt::Display,
    screen: &Entity<V>,
    turn: fn(&mut V, usize, &mut Context<V>),
) -> impl IntoElement {
    let screen = screen.clone();
    div()
        .id("pager")
        .aria_label(tr(label))
        .when(total > PAGE_SIZE, |this| {
            this.child(
                Pagination::new("pages")
                    .current_page(page + 1)
                    .total_pages(total.div_ceil(PAGE_SIZE))
                    .on_click(move |page, _, cx| {
                        let page = page.saturating_sub(1);
                        screen.update(cx, |screen, cx| turn(screen, page, cx));
                    }),
            )
        })
}

fn runs_table(runs: &[RunSummary], cx: &App) -> impl IntoElement {
    let columns = [
        (tr(t!("runs.collection")), None),
        (tr(t!("runs.status")), Some(130.)),
        (tr(t!("runs.progress")), Some(110.)),
        (tr(t!("environments.label")), Some(150.)),
        (tr(t!("runs.duration")), Some(100.)),
        (tr(t!("runs.started")), Some(190.)),
    ];
    let rows = runs.iter().map(|run| {
        let id = run.id.clone();
        let environment = run.environment_name.clone();
        let environment = environment.unwrap_or_else(|| t!("environments.none").into_owned());
        table_row(SharedString::from(format!("run-{id}")), cx)
            .aria_label(run.collection_name.clone())
            .tab_index(0)
            .cursor_pointer()
            .focus_visible(|style| style.bg(cx.theme().list_hover))
            .on_click(move |_, _, cx| {
                let route = Route::Run(id.clone());
                Store::global(cx).update(cx, |store, cx| store.go(route, cx));
            })
            .child(cell(None).font_medium().child(run.collection_name.clone()))
            .child(
                cell(Some(130.))
                    .h_flex()
                    .child(super::widgets::run_tag(run.status)),
            )
            .child(cell(Some(110.)).child(super::widgets::passed_of(run.passed, run.total)))
            .child(cell(Some(150.)).child(environment))
            .child(cell(Some(100.)).child(text::duration(run.duration_ms)))
            .child(cell(Some(190.)).child(text::date_time(&run.started_at)))
    });
    div()
        .id("runs-table")
        .role(Role::Table)
        .v_flex()
        .child(table_head(&columns, cx))
        .children(rows)
}
