use gpui_kit::component::StyledExt as _;
use gpui_kit::component::WindowExt as _;
use gpui_kit::component::input::{Input, InputEvent, InputState};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    App, AppContext as _, Context, Entity, IntoElement, ParentElement as _, Render, Styled as _,
    Subscription, Window, div,
};
use rust_i18n::t;
use serde_json::json;

use crate::api::{Collection, SavedRequest};
use crate::backend;
use crate::spec;
use crate::store::{Store, TabId};
use crate::ui::widgets::{act, choice, dialog_buttons, field, open_dialog, say, tr};

/// Saves the changes, or asks where to keep a request that is not saved yet.
pub fn save(id: TabId, window: &mut Window, cx: &mut App) {
    let Some(tab) = Store::get(cx).tab(id).cloned() else {
        return;
    };
    let Some(request) = tab.request_id.clone() else {
        open(id, window, cx);
        return;
    };
    if !tab.is_dirty() {
        return;
    }
    let sent = tab.draft;
    let body = json!({"spec": sent});
    let call = backend::call(cx, move |client| {
        client.patch::<SavedRequest>(&format!("/api/requests/{request}"), &body)
    });
    act(call, window, cx, move |request, window, cx| {
        Store::global(cx).update(cx, |store, cx| store.tab_saved(id, &sent, request, cx));
        say(t!("common.saved"), window, cx);
    });
}

struct SaveDialog {
    tab: TabId,
    name: Entity<InputState>,
    /// `None` means a new collection.
    collection: Option<String>,
    new_collection: Entity<InputState>,
    pending: bool,
    _subscriptions: [Subscription; 2],
}

fn open(id: TabId, window: &mut Window, cx: &mut App) {
    let store = Store::get(cx);
    let Some(tab) = store.tab(id) else {
        return;
    };
    let name = if tab.name.is_empty() {
        spec::name_from_url(&tab.draft.url)
    } else {
        tab.name.clone()
    };
    let collection = tab
        .collection_id
        .clone()
        .or_else(|| store.collections().first().map(|item| item.id.clone()));
    let name = cx.new(|cx| InputState::new(window, cx).default_value(name));
    let new_collection = cx.new(|cx| InputState::new(window, cx));
    let view = cx.new(|cx| SaveDialog {
        tab: id,
        collection,
        pending: false,
        _subscriptions: [
            cx.subscribe_in(&name, window, SaveDialog::input_event),
            cx.subscribe_in(&new_collection, window, SaveDialog::input_event),
        ],
        name: name.clone(),
        new_collection,
    });
    open_dialog(t!("requests.save_title"), 460., view, window, cx);
    name.update(cx, |name, cx| {
        name.focus(window, cx);
        name.select_all(window, cx);
    });
}

impl SaveDialog {
    fn input_event(
        &mut self,
        _: &Entity<InputState>,
        event: &InputEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        match event {
            InputEvent::PressEnter { .. } => self.submit(window, cx),
            InputEvent::Change => cx.notify(),
            _ => {}
        }
    }

    fn ready(&self, cx: &App) -> bool {
        let filled = |input: &Entity<InputState>| !input.read(cx).value().trim().is_empty();
        filled(&self.name) && (self.collection.is_some() || filled(&self.new_collection))
    }

    fn submit(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let store = Store::get(cx);
        let (Some(tab), Some(project)) = (store.tab(self.tab), store.project_id()) else {
            return;
        };
        if self.pending || !self.ready(cx) {
            return;
        }
        let (id, sent) = (self.tab, tab.draft.clone());
        let name = self.name.read(cx).value().trim().to_string();
        let collection = self.collection.clone();
        let new_collection = json!({
            "project_id": project,
            "name": self.new_collection.read(cx).value().trim(),
        });
        let spec = sent.clone();
        let call = backend::call(cx, move |client| {
            let collection = match collection {
                Some(id) => id,
                None => {
                    client
                        .post::<Collection>("/api/collections", &new_collection)?
                        .id
                }
            };
            client.post::<SavedRequest>(
                "/api/requests",
                &json!({"collection_id": collection, "name": name, "spec": spec}),
            )
        });
        self.pending = true;
        cx.notify();
        let this = cx.entity();
        cx.spawn_in(window, async move |_, cx| {
            let result = call.await;
            let _ = cx.update(|window, cx| match result {
                Ok(request) => {
                    window.close_dialog(cx);
                    Store::global(cx)
                        .update(cx, |store, cx| store.tab_saved(id, &sent, request, cx));
                    say(t!("common.saved"), window, cx);
                }
                Err(error) => {
                    this.update(cx, |this, cx| {
                        this.pending = false;
                        cx.notify();
                    });
                    // The new collection may exist already.
                    Store::global(cx).update(cx, |store, cx| store.refresh(cx));
                    crate::ui::widgets::fail(error, window, cx);
                }
            });
        })
        .detach();
    }
}

impl Render for SaveDialog {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let mut collections: Vec<_> = Store::get(cx)
            .collections()
            .iter()
            .map(|item| (Some(item.id.clone()), tr(&item.name)))
            .collect();
        collections.push((None, tr(t!("collections.new"))));
        let (choosing, saving) = (cx.entity(), cx.entity());
        div()
            .v_flex()
            .gap_4()
            .child(field(
                t!("common.name"),
                Input::new(&self.name)
                    .id("request-name")
                    .aria_label(tr(t!("common.name"))),
            ))
            .child(field(
                t!("requests.collection"),
                div().h_flex().child(choice(
                    "collection",
                    t!("requests.collection"),
                    collections,
                    &self.collection,
                    move |collection, _, cx| {
                        choosing.update(cx, |this, cx| {
                            this.collection = collection;
                            cx.notify();
                        });
                    },
                )),
            ))
            .when(self.collection.is_none(), |this| {
                this.child(field(
                    t!("requests.new_collection_name"),
                    Input::new(&self.new_collection)
                        .id("new-collection")
                        .aria_label(tr(t!("requests.new_collection_name"))),
                ))
            })
            .child(dialog_buttons(
                t!("common.save"),
                self.ready(cx),
                self.pending,
                move |window, cx| saving.update(cx, |this, cx| this.submit(window, cx)),
            ))
    }
}
