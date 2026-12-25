//! The tree of collections and requests next to the editor.

use std::collections::HashSet;

use gpui_kit::assets::IconName;
use gpui_kit::base::TestSupportExt as _;
use gpui_kit::component::alert::Alert;
use gpui_kit::component::button::{Button, ButtonVariants as _};
use gpui_kit::component::menu::{ContextMenuExt as _, DropdownMenu as _, PopupMenu, PopupMenuItem};
use gpui_kit::component::spinner::Spinner;
use gpui_kit::component::{ActiveTheme as _, Icon, Sizable as _, StyledExt as _};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    AnyElement, App, AppContext as _, Context, InteractiveElement as _, IntoElement,
    ParentElement as _, Render, Role, SharedString, StatefulInteractiveElement as _, Styled as _,
    Subscription, Window, div, px,
};
use rust_i18n::t;
use serde_json::{Value, json};

use super::dialogs;
use super::widgets::{
    act, ask_name, collection_look, confirm, fail, hint, icon_button, method_label, say, tr,
};
use crate::api::{
    Collection, RequestSpec, RequestSummary, RunSummary, SamplesResult, SavedRequest,
};
use crate::backend;
use crate::shell;
use crate::store::{Route, Store};

const MOVE_TARGETS: usize = 8;

#[derive(Clone)]
enum Dragged {
    Collection(String, SharedString),
    Request(String, SharedString),
}

impl Render for Dragged {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let (Self::Collection(_, name) | Self::Request(_, name)) = self;
        div()
            .px_3()
            .py_1()
            .rounded(cx.theme().radius)
            .bg(cx.theme().popover)
            .border_1()
            .border_color(cx.theme().border)
            .text_sm()
            .text_color(cx.theme().popover_foreground)
            .child(name.clone())
    }
}

pub struct CollectionsPanel {
    closed: HashSet<String>,
    _store: Subscription,
}

// What the menus do

fn refresh(cx: &mut App) {
    Store::global(cx).update(cx, |store, cx| store.refresh(cx));
}

fn with_request(
    id: &str,
    window: &mut Window,
    cx: &mut App,
    done: impl FnOnce(SavedRequest, &mut Window, &mut App) + 'static,
) {
    let path = format!("/api/requests/{id}");
    let call = backend::call(cx, move |client| client.get::<SavedRequest>(&path));
    act(call, window, cx, done);
}

fn open_request(id: &str, window: &mut Window, cx: &mut App) {
    with_request(id, window, cx, |request, _, cx| {
        Store::global(cx).update(cx, |store, cx| store.open_request(request, cx));
    });
}

pub fn new_collection(window: &mut Window, cx: &mut App) {
    ask_name(
        t!("collections.new"),
        "",
        t!("common.create"),
        window,
        cx,
        |name, window, cx| {
            let body = json!({"project_id": Store::get(cx).project_id(), "name": name});
            let call = backend::call(cx, move |client| {
                client.post::<Collection>("/api/collections", &body)
            });
            act(call, window, cx, |_, _, cx| refresh(cx));
        },
    );
}

fn new_request(collection: Option<String>, cx: &mut App) {
    Store::global(cx).update(cx, |store, cx| {
        store.new_draft("", collection, RequestSpec::default(), cx);
    });
}

pub fn start_run(collection: &str, window: &mut Window, cx: &mut App) {
    let environment = Store::get(cx).environment().map(|item| item.id.clone());
    start_run_with(collection, environment, window, cx);
}

fn start_run_with(
    collection: &str,
    environment: Option<String>,
    window: &mut Window,
    cx: &mut App,
) {
    let body = json!({"environment_id": environment});
    let path = format!("/api/collections/{collection}/runs");
    let call = backend::call(cx, move |client| client.post::<RunSummary>(&path, &body));
    act(call, window, cx, |run, _, cx| {
        Store::global(cx).update(cx, |store, cx| store.go(Route::Run(run.id), cx));
    });
}

pub fn run_samples(window: &mut Window, cx: &mut App) {
    let Some(project) = Store::get(cx).project_id() else {
        return;
    };
    let path = format!("/api/projects/{project}/samples");
    let call = backend::call(cx, move |client| {
        client.post_slow::<SamplesResult>(&path, &json!({}))
    });
    act(call, window, cx, |samples, window, cx| {
        say(t!("samples.started", service = samples.service), window, cx);
        let environment = Some(samples.environment_id);
        Store::global(cx).update(cx, |store, cx| {
            store.select_environment(environment.clone(), cx);
            store.refresh(cx);
        });
        start_run_with(&samples.collection_id, environment, window, cx);
    });
}

fn export(collection: &Collection, window: &mut Window, cx: &mut App) {
    let name: String = collection
        .name
        .chars()
        .map(|c| if r#"\/:*?"<>|"#.contains(c) { '_' } else { c })
        .collect();
    let path = format!("/api/collections/{}/export/postman", collection.id);
    let chosen = shell::choose_save_path(&format!("{name}.postman_collection.json"), cx);
    window
        .spawn(cx, async move |cx| {
            let Some(target) = chosen.await else {
                return;
            };
            let shown = target.display().to_string();
            let _ = cx.update(|window, cx| {
                let call = backend::call(cx, move |client| {
                    let document: Value = client.get(&path)?;
                    std::fs::write(&target, format!("{document:#}"))?;
                    Ok(())
                });
                act(call, window, cx, move |(), window, cx| {
                    say(t!("response.saved", path = shown), window, cx);
                });
            });
        })
        .detach();
}

fn move_collection(id: &str, to: usize, window: &mut Window, cx: &mut App) {
    let store = Store::global(cx);
    store.update(cx, |store, cx| store.move_collection(id, to, cx));
    let store = Store::get(cx);
    let ids: Vec<_> = store
        .collections()
        .iter()
        .map(|item| item.id.clone())
        .collect();
    let Some(project) = store.project_id() else {
        return;
    };
    let path = format!("/api/projects/{project}/collection-order");
    let call = backend::call(cx, move |client| {
        client.put::<Value>(&path, &json!({"collection_ids": ids}))
    });
    after_move(call, window, cx);
}

fn move_request(id: &str, collection: &str, position: usize, window: &mut Window, cx: &mut App) {
    Store::global(cx).update(cx, |store, cx| {
        store.move_request(id, collection, position, cx);
    });
    let path = format!("/api/requests/{id}");
    let body = json!({"collection_id": collection, "position": position});
    let call = backend::call(cx, move |client| client.patch::<Value>(&path, &body));
    after_move(call, window, cx);
}

/// The list is read again also after a failure: it shows the move already.
fn after_move(
    call: gpui_kit::Task<Result<Value, backend::ApiError>>,
    window: &mut Window,
    cx: &mut App,
) {
    window
        .spawn(cx, async move |cx| {
            let result = call.await;
            let _ = cx.update(|window, cx| {
                refresh(cx);
                if let Err(error) = result {
                    fail(error, window, cx);
                }
            });
        })
        .detach();
}

/// Removes something after a question.
fn delete(title: String, text: String, path: String, window: &mut Window, cx: &mut App) {
    confirm(
        title,
        text,
        t!("common.delete"),
        window,
        cx,
        move |window, cx| {
            let path = path.clone();
            let call = backend::call(cx, move |client| client.delete(&path));
            act(call, window, cx, |(), _, cx| refresh(cx));
        },
    );
}

fn rename(title: String, name: &str, path: String, window: &mut Window, cx: &mut App) {
    ask_name(
        title,
        name,
        t!("common.rename"),
        window,
        cx,
        move |name, window, cx| {
            let path = path.clone();
            let call = backend::call(cx, move |client| {
                client.patch::<Value>(&path, &json!({"name": name}))
            });
            act(call, window, cx, |_, _, cx| refresh(cx));
        },
    );
}

fn copy_name(name: &str) -> String {
    let name = t!("common.copy_name", name = name);
    name.chars().take(200).collect()
}

type Click = Box<dyn Fn(&mut Window, &mut App)>;

fn item(label: impl std::fmt::Display, click: Click) -> PopupMenuItem {
    PopupMenuItem::new(tr(label)).on_click(move |_, window, cx| click(window, cx))
}

fn collection_menu(id: &str, menu: PopupMenu, cx: &App) -> PopupMenu {
    let collections = Store::get(cx).collections();
    let Some(index) = collections.iter().position(|item| item.id == id) else {
        return menu;
    };
    let collection = collections[index].clone();
    let last = collections.len() - 1;
    let id = || id.to_string();
    let path = format!("/api/collections/{}", collection.id);
    let name = collection.name.clone();
    let has_requests = !collection.requests.is_empty();
    menu.item(item(t!("collections.new_request"), {
        let id = id();
        Box::new(move |_, cx| new_request(Some(id.clone()), cx))
    }))
    .item(
        item(t!("collections.run"), {
            let id = id();
            Box::new(move |window, cx| start_run(&id, window, cx))
        })
        .disabled(!has_requests),
    )
    .separator()
    .item(item(t!("collections.auth"), {
        let id = id();
        Box::new(move |window, cx| dialogs::collection_auth(&id, window, cx))
    }))
    .item(item(t!("collections.appearance"), {
        let id = id();
        Box::new(move |window, cx| dialogs::appearance(&id, window, cx))
    }))
    .item(item(t!("common.duplicate"), {
        let (path, name) = (format!("{path}/duplicate"), name.clone());
        Box::new(move |window, cx| {
            let (path, body) = (path.clone(), json!({"name": copy_name(&name)}));
            let call = backend::call(cx, move |client| client.post::<Value>(&path, &body));
            act(call, window, cx, |_, _, cx| refresh(cx));
        })
    }))
    .item(item(t!("collections.export"), {
        Box::new(move |window, cx| export(&collection, window, cx))
    }))
    .item(item(t!("common.rename"), {
        let (path, name) = (path.clone(), name.clone());
        Box::new(move |window, cx| {
            let title = t!("collections.rename").into_owned();
            rename(title, &name, path.clone(), window, cx);
        })
    }))
    .separator()
    .item(
        item(t!("requests.move_up"), {
            let id = id();
            Box::new(move |window, cx| move_collection(&id, index - 1, window, cx))
        })
        .disabled(index == 0),
    )
    .item(
        item(t!("requests.move_down"), {
            let id = id();
            Box::new(move |window, cx| move_collection(&id, index + 1, window, cx))
        })
        .disabled(index == last),
    )
    .separator()
    .item(
        item(
            t!("common.delete"),
            Box::new(move |window, cx| {
                let title = t!("collections.delete").into_owned();
                let text = t!("collections.delete_text", name = name).into_owned();
                delete(title, text, path.clone(), window, cx);
            }),
        )
        .danger(),
    )
}

fn request_menu(id: &str, menu: PopupMenu, cx: &App) -> PopupMenu {
    let collections = Store::get(cx).collections();
    let found = collections.iter().find_map(|collection| {
        let index = collection.requests.iter().position(|item| item.id == id)?;
        Some((collection, index))
    });
    let Some((collection, index)) = found else {
        return menu;
    };
    let name = collection.requests[index].name.clone();
    let last = collection.requests.len() - 1;
    let path = format!("/api/requests/{id}");
    let id = || id.to_string();
    let moved = |to: usize, target: &str| -> Click {
        let (id, target) = (id(), target.to_string());
        Box::new(move |window, cx| move_request(&id, &target, to, window, cx))
    };
    let menu = menu
        .item(item(t!("common.open"), {
            let id = id();
            Box::new(move |window, cx| open_request(&id, window, cx))
        }))
        .item(item(t!("requests.copy_curl"), {
            let id = id();
            Box::new(move |window, cx| {
                with_request(&id, window, cx, |request, window, cx| {
                    let store = Store::get(cx);
                    let body = json!({
                        "project_id": store.project_id(),
                        "environment_id": store.environment().map(|item| &item.id),
                        "collection_id": request.collection_id,
                        "spec": request.spec,
                    });
                    dialogs::copy_curl(body, window, cx);
                });
            })
        }))
        .item(item(t!("common.duplicate"), {
            let id = id();
            Box::new(move |window, cx| {
                with_request(&id, window, cx, |request, window, cx| {
                    let body = json!({
                        "collection_id": request.collection_id,
                        "name": copy_name(&request.name),
                        "spec": request.spec,
                    });
                    let call = backend::call(cx, move |client| {
                        client.post::<Value>("/api/requests", &body)
                    });
                    act(call, window, cx, |_, _, cx| refresh(cx));
                });
            })
        }))
        .item(item(t!("common.rename"), {
            let (path, name) = (path.clone(), name.clone());
            Box::new(move |window, cx| {
                let title = t!("requests.rename").into_owned();
                rename(title, &name, path.clone(), window, cx);
            })
        }))
        .separator()
        .item(
            item(
                t!("requests.move_up"),
                moved(index.saturating_sub(1), &collection.id),
            )
            .disabled(index == 0),
        )
        .item(
            item(t!("requests.move_down"), moved(index + 1, &collection.id))
                .disabled(index == last),
        );
    collections
        .iter()
        .filter(|item| item.id != collection.id)
        .take(MOVE_TARGETS)
        .fold(menu, |menu, target| {
            menu.item(item(
                t!("requests.move_to", name = target.name),
                moved(target.requests.len(), &target.id),
            ))
        })
        .separator()
        .item(
            item(
                t!("common.delete"),
                Box::new(move |window, cx| {
                    let title = t!("requests.delete").into_owned();
                    let text = t!("requests.delete_text", name = name).into_owned();
                    delete(title, text, path.clone(), window, cx);
                }),
            )
            .danger(),
        )
}

/// Puts the dragged row before `index` of the collection.
fn drop_on(
    dragged: &Dragged,
    collection: &str,
    index: Option<usize>,
    window: &mut Window,
    cx: &mut App,
) {
    let collections = Store::get(cx).collections();
    match dragged {
        Dragged::Request(id, _) => {
            let Some(target) = collections.iter().find(|item| item.id == collection) else {
                return;
            };
            let from = target.requests.iter().position(|item| item.id == *id);
            let count = target.requests.len() - usize::from(from.is_some());
            let to = match (index, from) {
                (Some(index), Some(from)) if from < index => index - 1,
                (Some(index), _) => index,
                (None, _) => count,
            };
            if from != Some(to) {
                move_request(id, collection, to, window, cx);
            }
        }
        Dragged::Collection(id, _) => {
            let place = |id: &str| collections.iter().position(|item| item.id == id);
            if let (Some(from), Some(to)) = (place(id), place(collection))
                && from != to
            {
                move_collection(id, to, window, cx);
            }
        }
    }
}

impl CollectionsPanel {
    pub fn new(cx: &mut Context<Self>) -> Self {
        Self {
            closed: HashSet::new(),
            _store: cx.observe(&Store::global(cx), |_, _, cx| cx.notify()),
        }
    }

    fn header(&self) -> impl IntoElement {
        div()
            .h_flex()
            .gap_1()
            .pl_3()
            .pr_2()
            .py_2()
            .child(
                div()
                    .flex_1()
                    .font_semibold()
                    .child(tr(t!("collections.title"))),
            )
            .child(
                icon_button("import", IconName::FileInput, t!("collections.import"))
                    .on_click(|_, window, cx| dialogs::import(window, cx)),
            )
            .child(
                icon_button("add", IconName::Plus, t!("common.add")).dropdown_menu(|menu, _, _| {
                    menu.item(item(
                        t!("collections.new_request"),
                        Box::new(|_, cx| new_request(None, cx)),
                    ))
                    .item(item(t!("collections.new"), Box::new(new_collection)))
                }),
            )
    }

    fn collection(&self, collection: &Collection, cx: &Context<Self>) -> impl IntoElement {
        let id = collection.id.clone();
        let open = !self.closed.contains(&id);
        let (color, icon) = collection_look(collection.color, collection.icon, cx);
        let name: SharedString = collection.name.clone().into();
        let hovered = cx.theme().list_hover;
        let dropped = cx.theme().sidebar_accent;
        let key = |part: &str| SharedString::from(format!("{part}-{id}"));
        let row = div()
            .id(key("collection"))
            .group("row")
            .role(Role::TreeItem)
            .aria_label(name.clone())
            .aria_expanded(open)
            .tab_index(0)
            .h_flex()
            .gap_2()
            .h_8()
            .pl_2()
            .pr_1()
            .rounded(cx.theme().radius)
            .hover(|style| style.bg(hovered))
            .focus_visible(|style| style.bg(hovered))
            .cursor_pointer()
            .on_click(cx.listener({
                let id = id.clone();
                move |this, _, _, cx| {
                    if !this.closed.remove(&id) {
                        this.closed.insert(id.clone());
                    }
                    cx.notify();
                }
            }))
            .on_drag(
                Dragged::Collection(id.clone(), name.clone()),
                |dragged, _, _, cx| cx.new(|_| dragged.clone()),
            )
            .drag_over::<Dragged>(move |style, _, _, _| style.bg(dropped))
            .on_drop({
                let id = id.clone();
                move |dragged: &Dragged, window, cx| drop_on(dragged, &id, None, window, cx)
            })
            .child(
                Icon::new(if open {
                    IconName::ChevronDown
                } else {
                    IconName::ChevronRight
                })
                .xsmall()
                .text_color(cx.theme().muted_foreground),
            )
            .child(Icon::new(icon).small().text_color(color))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .truncate()
                    .text_sm()
                    .font_medium()
                    .child(name.clone()),
            )
            .child(
                icon_button(
                    key("collection-menu"),
                    IconName::Ellipsis,
                    format!("{}: {name}", t!("common.actions")),
                )
                .xsmall()
                .dropdown_menu({
                    let id = id.clone();
                    move |menu, _, cx| collection_menu(&id, menu, cx)
                }),
            )
            .context_menu({
                let id = id.clone();
                move |menu, _, cx| collection_menu(&id, menu, cx)
            });
        div().v_flex().child(row).when(open, |this| {
            this.when(collection.requests.is_empty(), |this| {
                this.child(hint(t!("collections.no_requests"), cx).pl(px(34.)).py_1())
            })
            .children(
                collection
                    .requests
                    .iter()
                    .enumerate()
                    .map(|(index, request)| self.request(index, request, cx)),
            )
        })
    }

    fn request(
        &self,
        index: usize,
        request: &RequestSummary,
        cx: &Context<Self>,
    ) -> impl IntoElement {
        let id = request.id.clone();
        let name: SharedString = request.name.clone().into();
        let active = Store::get(cx)
            .active()
            .is_some_and(|tab| tab.request_id.as_ref() == Some(&id));
        let hovered = cx.theme().list_hover;
        let dropped = cx.theme().sidebar_accent;
        let key = |part: &str| SharedString::from(format!("{part}-{id}"));
        div()
            .id(key("request"))
            .test_support()
            .role(Role::TreeItem)
            .aria_label(format!("{} {name}", request.method))
            .aria_selected(active)
            .tab_index(0)
            .h_flex()
            .gap_1()
            .h_7()
            .pl(px(30.))
            .pr_1()
            .rounded(cx.theme().radius)
            .when(active, |row| row.bg(cx.theme().sidebar_accent))
            .hover(|style| style.bg(hovered))
            .focus_visible(|style| style.bg(hovered))
            .cursor_pointer()
            .on_click({
                let id = id.clone();
                move |_, window, cx| open_request(&id, window, cx)
            })
            .on_drag(
                Dragged::Request(id.clone(), name.clone()),
                |dragged, _, _, cx| cx.new(|_| dragged.clone()),
            )
            .drag_over::<Dragged>(move |style, dragged, _, _| match dragged {
                Dragged::Request(..) => style.bg(dropped),
                Dragged::Collection(..) => style,
            })
            .on_drop({
                let collection = request.collection_id.clone();
                move |dragged: &Dragged, window, cx| {
                    drop_on(dragged, &collection, Some(index), window, cx);
                }
            })
            .child(method_label(&request.method, cx))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .truncate()
                    .text_sm()
                    .child(name.clone()),
            )
            .child(
                icon_button(
                    key("request-menu"),
                    IconName::Ellipsis,
                    format!("{}: {name}", t!("common.actions")),
                )
                .xsmall()
                .dropdown_menu({
                    let id = id.clone();
                    move |menu, _, cx| request_menu(&id, menu, cx)
                }),
            )
            .context_menu(move |menu, _, cx| request_menu(&id, menu, cx))
    }

    fn tree(&self, cx: &Context<Self>) -> AnyElement {
        let store = Store::get(cx);
        if !store.is_loaded() {
            return match store.error() {
                Some(error) => div()
                    .v_flex()
                    .gap_2()
                    .p_2()
                    .child(Alert::error("load-error", error.to_string()))
                    .child(Button::new("retry").label(tr(t!("common.retry"))).on_click(
                        |_, _, cx| {
                            Store::global(cx).update(cx, |store, cx| store.load_projects(None, cx));
                        },
                    ))
                    .into_any_element(),
                None => div().p_3().child(Spinner::new()).into_any_element(),
            };
        }
        let samples = Button::new("samples")
            .small()
            .icon(IconName::FlaskConical)
            .label(tr(t!("samples.run")))
            .on_click(|_, window, cx| run_samples(window, cx));
        if store.collections().is_empty() {
            return div()
                .v_flex()
                .items_start()
                .gap_3()
                .p_2()
                .child(hint(t!("collections.empty"), cx))
                .child(
                    Button::new("new-collection")
                        .small()
                        .primary()
                        .label(tr(t!("collections.new")))
                        .on_click(|_, window, cx| new_collection(window, cx)),
                )
                .child(samples)
                .child(hint(t!("samples.hint"), cx))
                .into_any_element();
        }
        let collections: Vec<_> = store
            .collections()
            .iter()
            .map(|item| self.collection(item, cx).into_any_element())
            .collect();
        div()
            .id("tree")
            .role(Role::Tree)
            .aria_label(tr(t!("collections.title")))
            .v_flex()
            .children(collections)
            .into_any_element()
    }
}

impl Render for CollectionsPanel {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        div().v_flex().size_full().child(self.header()).child(
            div()
                .id("collections")
                .flex_1()
                .min_h_0()
                .px_1()
                .pb_3()
                .overflow_y_scroll()
                .child(self.tree(cx)),
        )
    }
}
