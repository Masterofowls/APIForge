use std::collections::HashMap;

use gpui_kit::assets::IconName;
use gpui_kit::component::button::{Button, ButtonVariants as _};
use gpui_kit::component::menu::{PopupMenu, PopupMenuItem};
use gpui_kit::component::resizable::{h_resizable, resizable_panel, v_resizable};
use gpui_kit::component::tab::{Tab as TabItem, TabBar};
use gpui_kit::component::{ActiveTheme as _, Sizable as _, StyledExt as _};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    App, AppContext as _, Context, Entity, FocusHandle, InteractiveElement as _, IntoElement,
    ParentElement as _, Render, ScrollHandle, StatefulInteractiveElement as _, Styled as _,
    Subscription, Window, div, px,
};
use rust_i18n::t;

use crate::api::RequestSpec;
use crate::store::{Store, StoreEvent, Tab, TabId};
use crate::text;
use crate::ui::collections::CollectionsPanel;
use crate::ui::dialogs;
use crate::ui::request::RequestView;
use crate::ui::response::ResponseView;
use crate::ui::widgets::{confirm, empty, icon_button, method_color, tr};
use crate::ui::{CloseTab, NewTab, SaveRequest, SendRequest};

/// A narrower window shows the answer below the request.
const SIDE_BY_SIDE: f32 = 1180.;

struct Views {
    request: Entity<RequestView>,
    response: Entity<ResponseView>,
}

pub struct RequestsScreen {
    focus: FocusHandle,
    collections: Entity<CollectionsPanel>,
    /// Made when a tab is shown for the first time.
    views: HashMap<TabId, Views>,
    shown: Option<TabId>,
    tabs_scroll: ScrollHandle,
    _subscriptions: [Subscription; 2],
}

fn new_tab(cx: &mut App) {
    Store::global(cx).update(cx, |store, cx| {
        store.new_draft("", None, RequestSpec::default(), cx);
    });
}

/// Closes the tabs; unsaved changes need a yes first.
fn close(ids: Vec<TabId>, window: &mut Window, cx: &mut App) {
    let store = Store::get(cx);
    let unsaved: Vec<_> = ids
        .iter()
        .filter_map(|id| store.tab(*id))
        .filter(|tab| tab.is_dirty())
        .collect();
    let question = match unsaved.as_slice() {
        [] => None,
        [tab] => Some(t!("requests.discard_text", name = tab.title()).into_owned()),
        many => {
            let count = u32::try_from(many.len()).unwrap_or(u32::MAX);
            Some(text::count("requests.discard_many", count))
        }
    };
    let close = move |cx: &mut App| {
        Store::global(cx).update(cx, |store, cx| {
            for id in &ids {
                store.close(*id, cx);
            }
        });
    };
    match question {
        None => close(cx),
        Some(question) => confirm(
            t!("requests.discard_title"),
            question,
            t!("requests.discard"),
            window,
            cx,
            move |_, cx| close(cx),
        ),
    }
}

fn tab_menu(tab: &Tab, all: Vec<TabId>, menu: PopupMenu) -> PopupMenu {
    let id = tab.id;
    let others: Vec<_> = all.iter().copied().filter(|item| *item != id).collect();
    menu.item(
        PopupMenuItem::new(tr(t!("common.save")))
            .disabled(!tab.is_dirty() && tab.request_id.is_some())
            .on_click(move |_, window, cx| dialogs::save(id, window, cx)),
    )
    .item(
        PopupMenuItem::new(tr(t!("common.duplicate"))).on_click(move |_, _, cx| {
            Store::global(cx).update(cx, |store, cx| {
                if let Some(tab) = store.tab(id).cloned() {
                    store.new_draft(tab.name, tab.collection_id, tab.draft, cx);
                }
            });
        }),
    )
    .item(
        PopupMenuItem::new(tr(t!("requests.copy_curl")))
            .disabled(tab.draft.url.trim().is_empty())
            .on_click(move |_, window, cx| {
                let store = Store::get(cx);
                if let Some(tab) = store.tab(id) {
                    let body = store.request_body(tab);
                    dialogs::copy_curl(body, window, cx);
                }
            }),
    )
    .separator()
    .item(
        PopupMenuItem::new(tr(t!("common.close")))
            .on_click(move |_, window, cx| close(vec![id], window, cx)),
    )
    .item(
        PopupMenuItem::new(tr(t!("requests.close_others")))
            .disabled(others.is_empty())
            .on_click(move |_, window, cx| close(others.clone(), window, cx)),
    )
    .item(
        PopupMenuItem::new(tr(t!("requests.close_all")))
            .on_click(move |_, window, cx| close(all.clone(), window, cx)),
    )
}

impl RequestsScreen {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let store = Store::global(cx);
        let mut screen = Self {
            focus: cx.focus_handle(),
            collections: cx.new(CollectionsPanel::new),
            views: HashMap::new(),
            shown: None,
            tabs_scroll: ScrollHandle::new(),
            _subscriptions: [
                cx.observe_in(&store, window, |this, _, window, cx| {
                    this.sync(window, cx);
                    cx.notify();
                }),
                cx.subscribe_in(&store, window, |this, _, event, window, cx| {
                    if let StoreEvent::DraftReplaced(id) = event {
                        this.views.remove(id);
                        this.sync(window, cx);
                    }
                }),
            ],
        };
        screen.sync(window, cx);
        screen
    }

    pub fn focus_handle(&self) -> FocusHandle {
        self.focus.clone()
    }

    /// Fields keep the language they were made in.
    pub fn translate(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.views.clear();
        self.sync(window, cx);
    }

    /// Keeps the views in step with the open tabs.
    fn sync(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let store = Store::get(cx);
        self.views.retain(|id, _| store.tab(*id).is_some());
        let active = store.active().cloned();
        let id = active.as_ref().map(|tab| tab.id);
        if let Some(tab) = &active
            && !self.views.contains_key(&tab.id)
        {
            let views = Views {
                request: cx.new(|cx| RequestView::new(tab, window, cx)),
                response: cx.new(|cx| ResponseView::new(tab.id, window, cx)),
            };
            self.views.insert(tab.id, views);
        }
        if self.shown == id {
            return;
        }
        self.shown = id;
        if let Some(index) = Store::get(cx).tabs().position(|tab| Some(tab.id) == id) {
            self.tabs_scroll.scroll_to_item(index);
        }
        // The field that had the focus is gone, and shortcuts need one inside.
        window.focus(&self.focus, cx);
        if let Some(tab) = active.filter(|tab| tab.draft.url.is_empty())
            && let Some(views) = self.views.get(&tab.id)
        {
            views
                .request
                .update(cx, |view, cx| view.focus_url(window, cx));
        }
    }

    // Shortcuts

    fn send(&mut self, _: &SendRequest, _: &mut Window, cx: &mut Context<Self>) {
        if let Some(id) = self.shown {
            Store::global(cx).update(cx, |store, cx| store.send(id, cx));
        }
    }

    fn save(&mut self, _: &SaveRequest, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(id) = self.shown {
            dialogs::save(id, window, cx);
        }
    }

    fn close_tab(&mut self, _: &CloseTab, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(id) = self.shown {
            close(vec![id], window, cx);
        }
    }

    // Drawing

    fn tabs(&self, wide: bool, cx: &Context<Self>) -> impl IntoElement {
        let store = Store::get(cx);
        let tabs: Vec<Tab> = store.tabs().cloned().collect();
        let ids: Vec<TabId> = tabs.iter().map(|tab| tab.id).collect();
        let below = store.response_below();
        let selected = ids.iter().position(|id| Some(*id) == self.shown);
        let items = tabs.iter().map(|tab| {
            let id = tab.id;
            let name = tab.title();
            let label = if tab.is_dirty() {
                format!("{} {name}, {}", tab.draft.method, t!("requests.unsaved"))
            } else {
                format!("{} {name}", tab.draft.method)
            };
            let short: String = if name.chars().count() > 26 {
                name.chars().take(25).chain(['…']).collect()
            } else {
                name.clone()
            };
            TabItem::new()
                .aria_label(label)
                .prefix(
                    div()
                        .pl_2()
                        .text_xs()
                        .font_semibold()
                        .text_color(method_color(&tab.draft.method, cx))
                        .child(tab.draft.method.clone()),
                )
                .label(short)
                .suffix(
                    div()
                        .h_flex()
                        .gap_1()
                        .pr_1()
                        .when(tab.is_dirty(), |this| {
                            this.child(div().size_1p5().rounded_full().bg(cx.theme().primary))
                        })
                        .child(
                            icon_button(
                                ("close-tab", id),
                                IconName::X,
                                t!("requests.close_tab", name = name),
                            )
                            .xsmall()
                            .on_click(move |_, window, cx| {
                                cx.stop_propagation();
                                close(vec![id], window, cx);
                            }),
                        ),
                )
        });
        let (clicked, for_menu) = (ids.clone(), ids);
        let buttons = div()
            .h_flex()
            .gap_1()
            .px_1()
            .child(
                icon_button("new-tab", IconName::Plus, t!("collections.new_request"))
                    .on_click(|_, _, cx| new_tab(cx)),
            )
            .when(wide && self.shown.is_some(), |line| {
                let (icon, label) = if below {
                    (IconName::PanelRight, t!("response.show_beside"))
                } else {
                    (IconName::PanelBottom, t!("response.show_below"))
                };
                line.child(icon_button("layout", icon, label).on_click(|_, _, cx| {
                    Store::global(cx).update(cx, |store, cx| store.toggle_layout(cx));
                }))
            });
        TabBar::new("request-tabs")
            .menu(true)
            .track_scroll(&self.tabs_scroll)
            .children(items)
            .suffix(buttons)
            .when_some(selected, TabBar::selected_index)
            .on_click(move |index, _, cx| {
                if let Some(id) = clicked.get(*index).copied() {
                    Store::global(cx).update(cx, |store, cx| store.activate(id, cx));
                }
            })
            .on_reorder(|from, to, _, cx| {
                Store::global(cx).update(cx, |store, cx| store.move_tab(from, to, cx));
            })
            .context_menu(move |index, menu, _, cx| {
                let id = for_menu.get(index).copied();
                match id.and_then(|id| Store::get(cx).tab(id)) {
                    Some(tab) => tab_menu(tab, for_menu.clone(), menu),
                    None => menu,
                }
            })
    }

    fn work_area(&self, wide: bool, cx: &Context<Self>) -> impl IntoElement {
        let views = self.shown.and_then(|id| self.views.get(&id));
        let Some(views) = views else {
            let action = Button::new("first-request")
                .primary()
                .label(tr(t!("collections.new_request")))
                .on_click(|_, _, cx| new_tab(cx));
            return empty(
                t!("requests.empty_title"),
                t!("requests.empty_text"),
                Some(action.into_any_element()),
                cx,
            )
            .into_any_element();
        };
        let request = resizable_panel().child(views.request.clone());
        let response = resizable_panel().child(views.response.clone());
        if wide && !Store::get(cx).response_below() {
            h_resizable("beside")
                .child(request.size_range(px(340.)..px(4000.)))
                .child(response.size(px(385.)).size_range(px(300.)..px(4000.)))
                .into_any_element()
        } else {
            v_resizable("below")
                .child(request.size_range(px(200.)..px(4000.)))
                .child(response.size_range(px(140.)..px(4000.)))
                .into_any_element()
        }
    }
}

impl Render for RequestsScreen {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let wide = window.viewport_size().width >= px(SIDE_BY_SIDE);
        div()
            .id("requests")
            .aria_label(tr(t!("nav.requests")))
            .size_full()
            .key_context("Requests")
            .track_focus(&self.focus)
            .on_action(cx.listener(Self::send))
            .on_action(cx.listener(Self::save))
            .on_action(cx.listener(Self::close_tab))
            .on_action(|_: &NewTab, _, cx| new_tab(cx))
            .child(
                h_resizable("collections-and-request")
                    .child(
                        resizable_panel()
                            .size(px(236.))
                            .size_range(px(200.)..px(460.))
                            .child(self.collections.clone()),
                    )
                    .child(
                        resizable_panel().child(
                            div()
                                .v_flex()
                                .size_full()
                                .min_w_0()
                                .child(self.tabs(wide, cx))
                                .child(div().flex_1().min_h_0().child(self.work_area(wide, cx))),
                        ),
                    ),
            )
    }
}
