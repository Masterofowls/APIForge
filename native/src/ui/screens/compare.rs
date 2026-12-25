use std::collections::BTreeMap;
use std::time::Duration;

use gpui_kit::component::StyledExt as _;
use gpui_kit::component::alert::Alert;
use gpui_kit::component::button::Button;
use gpui_kit::component::diff::{Diff, DiffFile, DiffMode, DiffState};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    AnyElement, App, AppContext as _, Context, Entity, InteractiveElement as _, IntoElement,
    ParentElement as _, Render, Role, SharedString, StatefulInteractiveElement as _, Styled as _,
    Task, Window, div, px,
};
use rust_i18n::t;
use similar::TextDiff;

use super::{Loaded, cell, page, section, table_head, table_row};
use crate::api::{HistoryDetail, StoredResponse};
use crate::backend;
use crate::store::{Route, Store};
use crate::text;
use crate::ui::widgets::{hint, status_color, tr};

/// A better answer than the one found in this time is not worth waiting for.
const DIFF_LIMIT: Duration = Duration::from_secs(2);
/// Two columns need this much space.
const SPLIT_WIDTH: f32 = 1150.;

pub struct CompareScreen {
    ids: (String, String),
    entries: Loaded<(HistoryDetail, HistoryDetail)>,
    /// `None` while it is computed or when there is nothing to show.
    diff: Option<Entity<DiffState>>,
    comparing: Task<()>,
}

type Headers = BTreeMap<String, String>;

fn headers(response: &StoredResponse) -> Headers {
    let mut headers = Headers::new();
    for (name, value) in &response.headers {
        headers
            .entry(name.to_lowercase())
            .and_modify(|known| *known = format!("{known}, {value}"))
            .or_insert_with(|| value.clone());
    }
    headers
}

/// Only the headers that differ.
fn changed_headers(
    old: &StoredResponse,
    new: &StoredResponse,
) -> Vec<(String, Option<String>, Option<String>)> {
    let (old, new) = (headers(old), headers(new));
    let mut names: Vec<_> = old.keys().chain(new.keys()).collect();
    names.sort_unstable();
    names.dedup();
    names
        .into_iter()
        .filter(|name| old.get(*name) != new.get(*name))
        .map(|name| (name.clone(), old.get(name).cloned(), new.get(name).cloned()))
        .collect()
}

fn patch(old: &str, new: &str) -> String {
    let formatted = text::format_json(old).zip(text::format_json(new));
    let is_json = formatted.is_some();
    let (mut old, mut new) = formatted.unwrap_or_else(|| (old.into(), new.into()));
    old.push('\n');
    new.push('\n');
    let name = if is_json { "body.json" } else { "body.txt" };
    TextDiff::configure()
        .timeout(DIFF_LIMIT)
        .diff_lines(&old, &new)
        .unified_diff()
        .context_radius(3)
        .header(&format!("a/{name}"), &format!("b/{name}"))
        .to_string()
}

impl CompareScreen {
    pub fn new(_: &mut Context<Self>) -> Self {
        Self {
            ids: Default::default(),
            entries: Loaded::new(),
            diff: None,
            comparing: Task::ready(()),
        }
    }

    pub fn show(&mut self, old: &str, new: &str, cx: &mut Context<Self>) {
        let ids = (old.to_string(), new.to_string());
        if self.ids != ids || self.entries.get().is_none() {
            *self = Self::new(cx);
            self.ids = ids;
            self.load(cx);
        }
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        let (old, new) = self.ids.clone();
        let call = backend::call(cx, move |client| {
            let old: HistoryDetail = client.get(&format!("/api/history/{old}"))?;
            let new: HistoryDetail = client.get(&format!("/api/history/{new}"))?;
            Ok((old, new))
        });
        self.comparing = cx.spawn(async move |this, cx| {
            let result = call.await;
            let bodies = result.as_ref().ok().and_then(|(old, new)| {
                let bodies = old.response.as_ref().zip(new.response.as_ref())?;
                Some((bodies.0.body.clone(), bodies.1.body.clone()))
            });
            let _ = this.update(cx, |this, cx| {
                this.entries.result = Some(result);
                cx.notify();
            });
            let Some((old, new)) = bodies.filter(|(old, new)| old != new) else {
                return;
            };
            let files = cx
                .background_spawn(async move { DiffFile::parse(&patch(&old, &new)) })
                .await;
            let _ = this.update(cx, |this, cx| {
                match files {
                    Ok(files) => {
                        this.diff = Some(cx.new(|cx| {
                            DiffState::new(files, cx)
                                .with_mode(DiffMode::Split)
                                .with_context_lines(Some(3))
                        }));
                    }
                    Err(error) => log::warn!("the diff could not be shown: {error}"),
                }
                cx.notify();
            });
        });
    }

    fn table(old: &HistoryDetail, new: &HistoryDetail, cx: &App) -> impl IntoElement {
        let status = |entry: &HistoryDetail| {
            let status = entry.item.status_code;
            let text = match status {
                Some(status) => status.to_string(),
                None => t!("runs.result_failed").into_owned(),
            };
            div()
                .font_semibold()
                .text_color(status_color(status, cx))
                .child(text)
                .into_any_element()
        };
        let both = |value: fn(&HistoryDetail) -> String| {
            [value(old).into_any_element(), value(new).into_any_element()]
        };
        let mut rows: Vec<(SharedString, [AnyElement; 2])> = vec![
            (
                tr(t!("history.request")),
                both(|entry| format!("{} {}", entry.item.method, entry.item.url)),
            ),
            (tr(t!("history.status")), [status(old), status(new)]),
            (
                tr(t!("history.duration")),
                both(|entry| text::duration(entry.item.duration_ms)),
            ),
            (
                tr(t!("history.size")),
                both(|entry| text::size(entry.item.size)),
            ),
        ];
        if let (Some(old), Some(new)) = (&old.response, &new.response) {
            rows.extend(
                changed_headers(old, new)
                    .into_iter()
                    .map(|(name, old, new)| {
                        let shown =
                            |value: Option<String>| value.unwrap_or("—".into()).into_any_element();
                        (name.into(), [shown(old), shown(new)])
                    }),
            );
        }
        let columns = [
            (tr(t!("compare.property")), Some(200.)),
            (tr(text::date_time(&old.item.created_at)), None),
            (tr(text::date_time(&new.item.created_at)), None),
        ];
        div()
            .id("comparison")
            .role(Role::Table)
            .v_flex()
            .child(table_head(&columns, cx))
            .children(rows.into_iter().enumerate().map(|(index, (name, values))| {
                table_row(("property", index), cx)
                    .items_start()
                    .child(cell(Some(200.)).font_medium().child(name))
                    .children(values.map(|value| div().flex_1().min_w_0().child(value)))
            }))
    }

    fn body(&self, old: &HistoryDetail, new: &HistoryDetail, cx: &App) -> AnyElement {
        let (Some(old), Some(new)) = (&old.response, &new.response) else {
            return Alert::info("no-body", tr(t!("compare.no_body"))).into_any_element();
        };
        let content = if old.body == new.body {
            hint(t!("compare.same_body"), cx).into_any_element()
        } else if let Some(diff) = &self.diff {
            div()
                .h(px(520.))
                .child(Diff::new(diff).header_visible(false))
                .into_any_element()
        } else {
            hint(t!("common.loading"), cx).into_any_element()
        };
        div()
            .v_flex()
            .gap_3()
            .when(old.truncated || new.truncated, |this| {
                this.child(Alert::info("truncated", tr(t!("compare.truncated"))))
            })
            .child(content)
            .into_any_element()
    }
}

impl Render for CompareScreen {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        if let Some(diff) = &self.diff {
            let mode = if window.viewport_size().width < px(SPLIT_WIDTH) {
                DiffMode::Unified
            } else {
                DiffMode::Split
            };
            if diff.read(cx).mode() != mode {
                diff.update(cx, |diff, cx| diff.set_mode(mode, cx));
            }
        }
        let this = cx.entity();
        let content = self.entries.draw(
            move |_, cx| this.update(cx, |this, cx| this.load(cx)),
            |(old, new)| {
                div()
                    .v_flex()
                    .gap_6()
                    .child(Self::table(old, new, cx))
                    .child(section(tr(t!("response.body")), self.body(old, new, cx)))
                    .into_any_element()
            },
        );
        let back = Button::new("to-history")
            .label(tr(t!("nav.history")))
            .on_click(|_, _, cx| {
                Store::global(cx).update(cx, |store, cx| store.go(Route::History, cx));
            });
        page(
            "compare",
            tr(t!("compare.title")),
            Some(back.into_any_element()),
            content,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn response(headers: &[(&str, &str)]) -> StoredResponse {
        StoredResponse {
            headers: headers
                .iter()
                .map(|(name, value)| ((*name).into(), (*value).into()))
                .collect(),
            body: String::new(),
            truncated: false,
        }
    }

    #[test]
    fn only_changed_headers_are_listed() {
        let old = response(&[("Date", "1"), ("Via", "a"), ("via", "b"), ("Age", "5")]);
        let new = response(&[("date", "2"), ("Via", "a, b")]);
        assert_eq!(
            changed_headers(&old, &new),
            [
                ("age".into(), Some("5".into()), None),
                ("date".into(), Some("1".into()), Some("2".into())),
            ]
        );
    }

    #[test]
    fn json_is_compared_by_lines() {
        let files = DiffFile::parse(&patch(r#"{"a":1,"b":2}"#, r#"{"a":1,"b":3}"#)).unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!((files[0].additions(), files[0].deletions()), (1, 1));
    }
}
