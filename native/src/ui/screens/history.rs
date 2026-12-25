use std::time::Duration;

use gpui_kit::component::button::{Button, ButtonVariants as _};
use gpui_kit::component::checkbox::Checkbox;
use gpui_kit::component::input::{Input, InputEvent, InputState};
use gpui_kit::component::menu::{ContextMenuExt as _, PopupMenuItem};
use gpui_kit::component::{ActiveTheme as _, Disableable as _, StyledExt as _};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    App, AppContext as _, Context, Entity, InteractiveElement as _, IntoElement,
    ParentElement as _, Render, Role, SharedString, StatefulInteractiveElement as _, Styled as _,
    Subscription, Task, Window, div, px,
};
use rust_i18n::t;
use serde_json::json;

use super::{Loaded, PAGE_SIZE, cell, page, pager, table_head, table_row};
use crate::api::{HistoryDetail, HistoryItem, Page};
use crate::backend;
use crate::store::{Route, Store};
use crate::text;
use crate::ui::dialogs;
use crate::ui::widgets::{act, confirm, empty, hint, method_label, say, status_color, tr};

const SEARCH_DELAY: Duration = Duration::from_millis(250);

pub struct HistoryScreen {
    items: Loaded<Page<HistoryItem>>,
    search: Entity<InputState>,
    page: usize,
    /// Two answers are compared, so a third one replaces the one chosen first.
    picked: Vec<HistoryItem>,
    waiting: Task<()>,
    _search: Subscription,
}

fn with_entry(
    id: &str,
    window: &mut Window,
    cx: &mut App,
    done: impl FnOnce(HistoryDetail, &mut Window, &mut App) + 'static,
) {
    let path = format!("/api/history/{id}");
    let call = backend::call(cx, move |client| client.get(&path));
    act(call, window, cx, done);
}

fn open(id: &str, window: &mut Window, cx: &mut App) {
    with_entry(id, window, cx, |entry, window, cx| {
        Store::global(cx).update(cx, |store, cx| {
            store.new_draft(entry.item.request_name, None, entry.spec, cx);
        });
        if entry.body_omitted {
            say(t!("history.body_omitted"), window, cx);
        }
    });
}

fn copy_curl(id: &str, window: &mut Window, cx: &mut App) {
    with_entry(id, window, cx, |entry, window, cx| {
        let store = Store::get(cx);
        let body = json!({
            "project_id": store.project_id(),
            "environment_id": store.environment().map(|item| &item.id),
            "collection_id": null,
            "spec": entry.spec,
        });
        dialogs::copy_curl(body, window, cx);
    });
}

impl HistoryScreen {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let search = cx.new(|cx| InputState::new(window, cx).placeholder(tr(t!("history.search"))));
        Self {
            items: Loaded::new(),
            page: 0,
            picked: Vec::new(),
            waiting: Task::ready(()),
            _search: cx.subscribe(&search, |this, _, event, cx| {
                if matches!(event, InputEvent::Change) {
                    this.search_later(cx);
                }
            }),
            search,
        }
    }

    pub fn clear(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        *self = Self::new(window, cx);
    }

    fn search_later(&mut self, cx: &mut Context<Self>) {
        self.waiting = cx.spawn(async move |this, cx| {
            cx.background_executor().timer(SEARCH_DELAY).await;
            let _ = this.update(cx, |this, cx| this.turn(0, cx));
        });
    }

    fn turn(&mut self, page: usize, cx: &mut Context<Self>) {
        self.page = page;
        self.load(cx);
    }

    pub fn load(&mut self, cx: &mut Context<Self>) {
        let Some(project) = Store::get(cx).project_id() else {
            return;
        };
        let path = format!(
            "/api/projects/{project}/history?search={}&limit={PAGE_SIZE}&offset={}",
            backend::query(self.search.read(cx).value().trim()),
            self.page * PAGE_SIZE,
        );
        let call = backend::call(cx, move |client| client.get(&path));
        self.items.read(call, |this: &mut Self| &mut this.items, cx);
    }

    fn is_picked(&self, id: &str) -> bool {
        self.picked.iter().any(|item| item.id == id)
    }

    fn pick(&mut self, item: &HistoryItem, cx: &mut Context<Self>) {
        if self.is_picked(&item.id) {
            self.picked.retain(|picked| picked.id != item.id);
        } else {
            if self.picked.len() == 2 {
                self.picked.remove(0);
            }
            self.picked.push(item.clone());
        }
        cx.notify();
    }

    fn compare(&self, cx: &mut App) {
        if let [first, second] = self.picked.as_slice() {
            let (old, new) = if first.created_at <= second.created_at {
                (first, second)
            } else {
                (second, first)
            };
            let route = Route::Compare(old.id.clone(), new.id.clone());
            Store::global(cx).update(cx, |store, cx| store.go(route, cx));
        }
    }

    fn delete_all(&self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(project) = Store::get(cx).project_id() else {
            return;
        };
        let path = format!("/api/projects/{project}/history");
        let this = cx.entity();
        confirm(
            t!("history.clear"),
            t!("history.clear_text"),
            t!("common.clear"),
            window,
            cx,
            move |window, cx| {
                let (path, this) = (path.clone(), this.clone());
                let call = backend::call(cx, move |client| client.delete(&path));
                act(call, window, cx, move |(), _, cx| {
                    this.update(cx, |this, cx| {
                        this.picked.clear();
                        this.turn(0, cx);
                    });
                });
            },
        );
    }

    fn actions(&self, cx: &Context<Self>) -> impl IntoElement {
        let empty = self.items.get().is_none_or(|items| items.total == 0);
        div()
            .h_flex()
            .gap_2()
            .child(
                div().w(px(260.)).child(
                    Input::new(&self.search)
                        .id("search")
                        .cleanable(true)
                        .aria_label(tr(t!("history.search"))),
                ),
            )
            .child(
                Button::new("compare")
                    .label(tr(t!("history.compare")))
                    .tooltip(tr(t!("history.compare_hint")))
                    .disabled(self.picked.len() != 2)
                    .on_click(cx.listener(|this, _, _, cx| this.compare(cx))),
            )
            .child(
                Button::new("clear-history")
                    .ghost()
                    .label(tr(t!("common.clear")))
                    .disabled(empty)
                    .on_click(cx.listener(|this, _, window, cx| this.delete_all(window, cx))),
            )
    }

    fn row(&self, item: &HistoryItem, cx: &Context<Self>) -> impl IntoElement {
        let name = format!("{} {}", item.method, item.url);
        let picked = self.is_picked(&item.id);
        let id = item.id.clone();
        let from_run = (item.source == "run").then(|| t!("history.from_run").into_owned());
        let named = Some(item.request_name.clone()).filter(|name| !name.is_empty());
        let detail: Vec<_> = from_run.into_iter().chain(named).collect();
        let menu = {
            let (item, this) = (item.clone(), cx.entity());
            move |menu: gpui_kit::component::menu::PopupMenu| {
                let (opened, copied) = (item.id.clone(), item.id.clone());
                let (picking, this) = (item.clone(), this.clone());
                let pick = if picked {
                    t!("history.unpick")
                } else {
                    t!("history.pick")
                };
                menu.item(
                    PopupMenuItem::new(tr(t!("common.open")))
                        .on_click(move |_, window, cx| open(&opened, window, cx)),
                )
                .item(PopupMenuItem::new(tr(pick)).on_click(move |_, _, cx| {
                    this.update(cx, |this, cx| this.pick(&picking, cx));
                }))
                .item(
                    PopupMenuItem::new(tr(t!("requests.copy_curl")))
                        .on_click(move |_, window, cx| copy_curl(&copied, window, cx)),
                )
            }
        };
        let picking = item.clone();
        table_row(SharedString::from(format!("entry-{id}")), cx)
            .aria_label(tr(t!("history.open", name = name)))
            .when(picked, |row| row.bg(cx.theme().accent))
            .tab_index(0)
            .cursor_pointer()
            .focus_visible(|style| style.bg(cx.theme().list_hover))
            .on_click(move |_, window, cx| open(&id, window, cx))
            .child(
                // The row opens the entry, the box must not.
                div()
                    .id("pick")
                    .w(px(24.))
                    .flex_none()
                    .on_click(|_, _, cx| cx.stop_propagation())
                    .child(
                        Checkbox::new(SharedString::from(format!("pick-{}", item.id)))
                            .accessibility_label(tr(t!("history.pick_item", name = name)))
                            .checked(picked)
                            .on_change(cx.listener(move |this, _, _, cx| {
                                this.pick(&picking, cx);
                            })),
                    ),
            )
            .child(cell(Some(190.)).child(text::date_time(&item.created_at)))
            .child(
                cell(None)
                    .h_flex()
                    .child(method_label(&item.method, cx))
                    .child(
                        div()
                            .v_flex()
                            .flex_1()
                            .min_w_0()
                            .child(div().w_full().truncate().child(item.url.clone()))
                            .when(!detail.is_empty(), |this| {
                                this.child(hint(detail.join(": "), cx).text_xs().truncate())
                            }),
                    ),
            )
            .child(
                cell(Some(70.))
                    .text_color(status_color(item.status_code, cx))
                    .child(match item.status_code {
                        Some(status) => status.to_string(),
                        None => "—".into(),
                    }),
            )
            .child(cell(Some(110.)).child(text::duration(item.duration_ms)))
            .child(cell(Some(80.)).child(text::size(item.size)))
            .context_menu(move |popup, _, _| menu(popup))
    }

    fn table(&self, items: &[HistoryItem], cx: &Context<Self>) -> impl IntoElement {
        let columns = [
            ("".into(), Some(24.)),
            (tr(t!("history.time")), Some(190.)),
            (tr(t!("history.request")), None),
            (tr(t!("history.status")), Some(70.)),
            (tr(t!("history.duration")), Some(110.)),
            (tr(t!("history.size")), Some(80.)),
        ];
        div()
            .id("history-table")
            .role(Role::Table)
            .v_flex()
            .child(table_head(&columns, cx))
            .children(items.iter().map(|item| self.row(item, cx)))
    }
}

impl Render for HistoryScreen {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let actions = self.actions(cx).into_any_element();
        let this = cx.entity();
        let retry = this.clone();
        let content = self.items.draw(
            move |_, cx| retry.update(cx, |this, cx| this.load(cx)),
            |items| {
                if items.total == 0 {
                    return if self.search.read(cx).value().trim().is_empty() {
                        empty(
                            t!("history.empty_title"),
                            t!("history.empty_text"),
                            None,
                            cx,
                        )
                        .into_any_element()
                    } else {
                        hint(t!("history.nothing_found"), cx).into_any_element()
                    };
                }
                div()
                    .v_flex()
                    .gap_4()
                    .child(self.table(&items.items, cx))
                    .child(pager(
                        self.page,
                        items.total,
                        t!("history.page"),
                        &this,
                        Self::turn,
                    ))
                    .into_any_element()
            },
        );
        page("history", tr(t!("nav.history")), Some(actions), content)
    }
}
