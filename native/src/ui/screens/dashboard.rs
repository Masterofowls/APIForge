use gpui_kit::component::button::{Button, ButtonVariants as _};
use gpui_kit::component::{ActiveTheme as _, StyledExt as _};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    App, Context, Hsla, InteractiveElement as _, IntoElement, ParentElement as _, Render, Role,
    StatefulInteractiveElement as _, Styled as _, Window, div, px, relative,
};
use rust_i18n::t;

use super::{Loaded, page, runs_table, section};
use crate::api::{Dashboard, Day};
use crate::backend;
use crate::store::{Route, Store};
use crate::text;
use crate::ui::widgets::{empty, hint, passed_of, tr};

pub struct DashboardScreen {
    data: Loaded<Dashboard>,
}

fn go(route: Route, cx: &mut App) {
    Store::global(cx).update(cx, |store, cx| store.go(route, cx));
}

fn card(title: String, value: String, cx: &App) -> impl IntoElement {
    div()
        .v_flex()
        .flex_1()
        .min_w(px(180.))
        .gap_1()
        .p_4()
        .rounded(cx.theme().radius)
        .border_1()
        .border_color(cx.theme().border)
        .child(hint(title, cx))
        .child(div().text_2xl().font_semibold().child(value))
}

/// Stacked bars: failed responses on top of the successful ones.
fn chart(days: &[Day], cx: &App) -> impl IntoElement {
    let most = days
        .iter()
        .map(|day| day.succeeded + day.failed)
        .max()
        .unwrap_or(0)
        .max(1);
    let (good, bad) = (cx.theme().success, cx.theme().danger);
    let part = |count: u32, color: Hsla| {
        #[allow(clippy::cast_precision_loss)]
        let share = count as f32 / most as f32;
        div().w_full().h(relative(share)).bg(color)
    };
    let bars = days.iter().enumerate().map(|(index, day)| {
        let name = format!(
            "{}: {} {}, {} {}",
            text::day(&day.date),
            t!("dashboard.succeeded"),
            day.succeeded,
            t!("dashboard.failed"),
            day.failed
        );
        let shown = name.clone();
        div()
            .id(("day", index))
            .role(Role::ListItem)
            .aria_label(name)
            .tooltip(move |window, cx| {
                gpui_kit::component::tooltip::Tooltip::new(shown.clone()).build(window, cx)
            })
            .v_flex()
            .flex_1()
            .min_w_0()
            .h_full()
            .gap_1()
            .child(
                div().v_flex().flex_1().min_h_0().justify_end().child(
                    div()
                        .v_flex()
                        .size_full()
                        .justify_end()
                        .overflow_hidden()
                        .child(part(day.failed, bad))
                        .child(part(day.succeeded, good)),
                ),
            )
            .child(
                div()
                    .text_xs()
                    .text_center()
                    .text_color(cx.theme().muted_foreground)
                    .child(text::day(&day.date)),
            )
    });
    let legend = |color: Hsla, name: String| {
        div()
            .h_flex()
            .gap_1p5()
            .child(div().size_2p5().bg(color))
            .child(hint(name, cx))
    };
    div()
        .v_flex()
        .gap_3()
        .child(
            div()
                .h_flex()
                .gap_4()
                .child(legend(good, t!("dashboard.succeeded").into_owned()))
                .child(legend(bad, t!("dashboard.failed").into_owned()))
                .child(div().flex_1())
                .child(hint(
                    t!("dashboard.most", count = text::number(most.into())),
                    cx,
                )),
        )
        .child(
            div()
                .id("days")
                .role(Role::List)
                .aria_label(tr(t!("dashboard.by_day")))
                .h_flex()
                .items_stretch()
                .h(px(190.))
                .gap_2()
                .children(bars),
        )
}

impl DashboardScreen {
    pub fn new(_: &mut Context<Self>) -> Self {
        Self {
            data: Loaded::new(),
        }
    }

    pub fn load(&mut self, cx: &mut Context<Self>) {
        let Some(project) = Store::get(cx).project_id() else {
            return;
        };
        let path = format!("/api/projects/{project}/dashboard");
        let call = backend::call(cx, move |client| client.get(&path));
        self.data.read(call, |this: &mut Self| &mut this.data, cx);
    }

    fn overview(data: &Dashboard, cx: &App) -> impl IntoElement {
        let none = || t!("dashboard.no_data").into_owned();
        let rate = if data.requests > 0 {
            text::percent(data.succeeded, data.requests)
        } else {
            none()
        };
        let runs = if data.runs > 0 {
            passed_of(data.runs_passed, data.runs)
        } else {
            none()
        };
        let cards = [
            ("requests", text::number(data.requests.into())),
            ("success_rate", rate),
            ("average", data.average_ms.map_or_else(none, text::duration)),
            ("runs", runs),
        ];
        div()
            .v_flex()
            .gap_6()
            .child(hint(t!("dashboard.period"), cx).mt(px(-12.)))
            .child(div().h_flex().flex_wrap().items_stretch().gap_3().children(
                cards.map(|(key, value)| {
                    card(t!(format!("dashboard.{key}")).into_owned(), value, cx)
                }),
            ))
            .child(section(tr(t!("dashboard.by_day")), chart(&data.days, cx)))
            .when(!data.recent_runs.is_empty(), |this| {
                this.child(
                    section(
                        tr(t!("dashboard.recent_runs")),
                        runs_table(&data.recent_runs, cx),
                    )
                    .child(
                        div().h_flex().child(
                            Button::new("all-runs")
                                .label(tr(t!("dashboard.all_runs")))
                                .on_click(|_, _, cx| go(Route::Runs, cx)),
                        ),
                    ),
                )
            })
    }
}

impl Render for DashboardScreen {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let this = cx.entity();
        let content = self.data.draw(
            move |_, cx| this.update(cx, |this, cx| this.load(cx)),
            |data| {
                if data.requests == 0 && data.runs == 0 {
                    let action = Button::new("to-requests")
                        .primary()
                        .label(tr(t!("dashboard.to_requests")))
                        .on_click(|_, _, cx| go(Route::Requests, cx));
                    return empty(
                        t!("dashboard.empty_title"),
                        t!("dashboard.empty_text"),
                        Some(action.into_any_element()),
                        cx,
                    )
                    .into_any_element();
                }
                Self::overview(data, cx).into_any_element()
            },
        );
        page("dashboard", tr(t!("nav.dashboard")), None, content)
    }
}
