//! The frame around the screens: title bar, navigation, and backend status.

mod auth;
mod checks;
mod collections;
mod dialogs;
mod key_values;
mod request;
mod response;
mod screens;
mod suggest;
#[cfg(test)]
mod tests;
pub mod theme;
mod widgets;

use gpui_kit::assets::IconName;
use gpui_kit::component::alert::Alert;
use gpui_kit::component::button::{Button, ButtonVariants as _};
use gpui_kit::component::menu::{DropdownMenu as _, PopupMenuItem};
use gpui_kit::component::sidebar::{Sidebar, SidebarMenu, SidebarMenuItem};
use gpui_kit::component::spinner::Spinner;
use gpui_kit::component::status_bar::StatusBar;
use gpui_kit::component::{ActiveTheme as _, Sizable as _, StyledExt as _, TitleBar};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    AnyElement, AnyView, App, AppContext as _, Context, Entity, ExternalPaths, FocusHandle,
    InteractiveElement as _, IntoElement, KeyBinding, MouseButton, ParentElement as _, Render,
    Styled as _, Subscription, Window, actions, div, px,
};
use rust_i18n::t;
use serde_json::json;

use crate::api::Project;
use crate::backend::{self, Backend, Status};
use crate::shell::settings::Language;
use crate::shell::updates::{UpdateStatus, Updates};
use crate::shell::{self, FilesOpened, Shell};
use crate::store::{Route, Store, StoreEvent};
use screens::{
    CompareScreen, DashboardScreen, EnvironmentsScreen, HistoryScreen, RequestsScreen, RunScreen,
    RunsScreen, SettingsScreen,
};
use widgets::{act, ask_name, choice, confirm, hint, icon_button, tr};

actions!(
    apiforge,
    [
        SendRequest,
        SaveRequest,
        NewTab,
        CloseTab,
        OpenFiles,
        OpenLink
    ]
);

/// A narrower window has no space for the names of the screens.
const WIDE_NAVIGATION: f32 = 1080.;

const NAVIGATION: [(&str, IconName, Route); 6] = [
    ("dashboard", IconName::LayoutDashboard, Route::Dashboard),
    ("requests", IconName::Send, Route::Requests),
    ("environments", IconName::Braces, Route::Environments),
    ("runs", IconName::CirclePlay, Route::Runs),
    ("history", IconName::Clock, Route::History),
    ("settings", IconName::Settings, Route::Settings),
];

pub fn bind_keys(cx: &mut App) {
    let [send, save, new, close, open] = if cfg!(target_os = "macos") {
        ["cmd-enter", "cmd-s", "cmd-t", "cmd-w", "cmd-o"]
    } else {
        ["ctrl-enter", "ctrl-s", "ctrl-t", "ctrl-w", "ctrl-o"]
    };
    // Fields and editors bind Ctrl+Enter themselves, so they need their own line.
    cx.bind_keys([
        KeyBinding::new(send, SendRequest, Some("Requests")),
        KeyBinding::new(send, SendRequest, Some("Requests > Input")),
        KeyBinding::new(save, SaveRequest, Some("Requests")),
        KeyBinding::new(new, NewTab, Some("Requests")),
        KeyBinding::new(close, CloseTab, Some("Requests")),
        KeyBinding::new(open, OpenFiles, Some("Workspace")),
    ]);
}

pub struct Workspace {
    focus: FocusHandle,
    route: Route,
    language: Language,
    dashboard: Entity<DashboardScreen>,
    requests: Entity<RequestsScreen>,
    environments: Entity<EnvironmentsScreen>,
    runs: Entity<RunsScreen>,
    run: Entity<RunScreen>,
    history: Entity<HistoryScreen>,
    compare: Entity<CompareScreen>,
    settings: Entity<SettingsScreen>,
    _subscriptions: Vec<Subscription>,
}

impl Workspace {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let store = Store::global(cx);
        Self {
            focus: cx.focus_handle(),
            route: Store::get(cx).route().clone(),
            language: shell::settings(cx).language,
            dashboard: cx.new(DashboardScreen::new),
            requests: cx.new(|cx| RequestsScreen::new(window, cx)),
            environments: cx.new(|cx| EnvironmentsScreen::new(window, cx)),
            runs: cx.new(RunsScreen::new),
            run: cx.new(RunScreen::new),
            history: cx.new(|cx| HistoryScreen::new(window, cx)),
            compare: cx.new(CompareScreen::new),
            settings: cx.new(SettingsScreen::new),
            _subscriptions: vec![
                cx.observe(&Backend::global(cx), |_, _, cx| cx.notify()),
                cx.observe(&Updates::global(cx), |_, _, cx| cx.notify()),
                cx.observe_global_in::<Shell>(window, |this, window, cx| {
                    let language = shell::settings(cx).language;
                    if this.language != language {
                        this.language = language;
                        this.translate(window, cx);
                    }
                }),
                cx.observe_in(&store, window, |this, store, window, cx| {
                    let route = store.read(cx).route().clone();
                    if this.route != route {
                        this.route = route;
                        this.open_screen(window, cx);
                    }
                    cx.notify();
                }),
                cx.subscribe_in(&store, window, |this, _, event, window, cx| {
                    if matches!(event, StoreEvent::ProjectChanged) {
                        this.project_changed(window, cx);
                    }
                }),
                cx.subscribe_in(&shell::files(cx), window, |_, _, event, window, cx| {
                    let FilesOpened(files) = event;
                    dialogs::import_files(files.clone(), window, cx);
                }),
            ],
        }
    }

    fn translate(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.requests
            .update(cx, |screen, cx| screen.translate(window, cx));
        self.environments
            .update(cx, |screen, cx| screen.translate(window, cx));
        self.history
            .update(cx, |screen, cx| screen.clear(window, cx));
        cx.notify();
    }

    /// Lists are read again each time they are opened.
    fn open_screen(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        match self.route.clone() {
            Route::Dashboard => self.dashboard.update(cx, DashboardScreen::load),
            Route::Runs => self.runs.update(cx, RunsScreen::load),
            Route::Run(id) => self.run.update(cx, |run, cx| run.show(&id, window, cx)),
            Route::History => self.history.update(cx, HistoryScreen::load),
            Route::Compare(old, new) => self
                .compare
                .update(cx, |compare, cx| compare.show(&old, &new, cx)),
            Route::Requests | Route::Environments | Route::Settings => {}
        }
        if self.route == Route::Requests {
            self.requests.read(cx).focus_handle().focus(window, cx);
        } else {
            window.focus(&self.focus, cx);
        }
    }

    fn project_changed(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.dashboard = cx.new(DashboardScreen::new);
        self.runs = cx.new(RunsScreen::new);
        self.run.update(cx, |run, cx| run.clear(window, cx));
        self.history
            .update(cx, |history, cx| history.clear(window, cx));
        self.route = Store::get(cx).route().clone();
        self.open_screen(window, cx);
        cx.notify();
    }

    fn screen(&self) -> AnyView {
        match self.route {
            Route::Dashboard => self.dashboard.clone().into(),
            Route::Requests => self.requests.clone().into(),
            Route::Environments => self.environments.clone().into(),
            Route::Runs => self.runs.clone().into(),
            Route::Run(_) => self.run.clone().into(),
            Route::History => self.history.clone().into(),
            Route::Compare(..) => self.compare.clone().into(),
            Route::Settings => self.settings.clone().into(),
        }
    }

    // Drawing

    fn navigation(&self, collapsed: bool) -> impl IntoElement {
        let current = match &self.route {
            Route::Run(_) => &Route::Runs,
            Route::Compare(..) => &Route::History,
            route => route,
        };
        let items = NAVIGATION.map(|(id, icon, route)| {
            SidebarMenuItem::new(tr(t!(format!("nav.{id}"))))
                .id(id)
                .icon(icon)
                .active(route == *current)
                .on_click(move |_, _, cx| {
                    let route = route.clone();
                    Store::global(cx).update(cx, |store, cx| store.go(route, cx));
                })
        });
        Sidebar::new("navigation")
            .w(px(180.))
            .collapsed(collapsed)
            .border_0()
            .bg(gpui_kit::transparent_black())
            .child(SidebarMenu::new().children(items))
    }

    fn title(&self, cx: &Context<Self>) -> impl IntoElement {
        let store = Store::get(cx);
        let project = store.project().cloned();
        let choices = || div().on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation());
        div()
            .h_flex()
            .flex_1()
            .gap_3()
            .text_sm()
            .child(div().font_semibold().child(shell::app_name(cx)))
            .when_some(project, |this, project| {
                this.child(choices().child(project_menu(&project, store.projects().to_vec())))
                    .child(choices().child(environment_menu(cx)))
            })
    }

    fn status(cx: &Context<Self>) -> impl IntoElement {
        let (color, text) = match Backend::global(cx).read(cx).status() {
            Status::Starting => (cx.theme().warning, t!("backend.starting")),
            Status::Ready => (cx.theme().success, t!("backend.ready")),
            Status::Failed(_) => (cx.theme().danger, t!("backend.failed")),
        };
        div()
            .h_flex()
            .gap_2()
            .child(div().size_2().rounded_full().bg(color))
            .child(tr(text))
    }

    fn update_button(cx: &Context<Self>) -> impl IntoElement {
        let updates = Updates::global(cx);
        let ready = matches!(updates.read(cx).status(), UpdateStatus::Ready(_));
        div().when(ready, |this| {
            this.child(
                Button::new("install-update")
                    .primary()
                    .xsmall()
                    .label(tr(t!("updates.install")))
                    .on_click(move |_, _, cx| {
                        updates.update(cx, |updates, cx| updates.install(cx));
                    }),
            )
        })
    }

    /// Why the backend does not work, with the ways out.
    fn problem(cx: &Context<Self>) -> Option<AnyElement> {
        let backend = Backend::global(cx);
        let Status::Failed(reason) = backend.read(cx).status() else {
            return None;
        };
        let reason = reason.clone();
        Some(
            div()
                .v_flex()
                .gap_3()
                .p_4()
                .child(Alert::error("backend-error", reason).title(tr(t!("backend.failed"))))
                .child(
                    div()
                        .h_flex()
                        .gap_2()
                        .child(
                            Button::new("restart-backend")
                                .primary()
                                .label(tr(t!("backend.restart")))
                                .on_click(move |_, _, cx| {
                                    backend.update(cx, |backend, cx| backend.restart(cx));
                                }),
                        )
                        .child(
                            Button::new("open-log")
                                .label(tr(t!("backend.log")))
                                .on_click(|_, _, cx| {
                                    let log = shell::backend_log(cx);
                                    cx.open_with_system(&log);
                                }),
                        ),
                )
                .into_any_element(),
        )
    }

    fn content(&self, cx: &Context<Self>) -> impl IntoElement {
        let store = Store::get(cx);
        let problem = Self::problem(cx);
        // Settings need no backend, and open requests stay usable without it.
        let usable = store.project().is_some() || self.route == Route::Settings;
        let waiting = !usable && problem.is_none();
        div()
            .v_flex()
            .size_full()
            .children(problem)
            .when(usable, |this| {
                this.child(div().flex_1().min_h_0().child(self.screen()))
            })
            .when(waiting, |this| {
                this.items_center()
                    .justify_center()
                    .gap_3()
                    .map(|this| match store.error() {
                        Some(error) => this
                            .child(div().child(Alert::error("load-error", error.to_string())))
                            .child(Button::new("retry").label(tr(t!("common.retry"))).on_click(
                                |_, _, cx| {
                                    Store::global(cx)
                                        .update(cx, |store, cx| store.load_projects(None, cx));
                                },
                            )),
                        None => this
                            .child(Spinner::new())
                            .child(hint(t!("backend.starting"), cx)),
                    })
            })
    }
}

fn environment_menu(cx: &App) -> impl IntoElement {
    let store = Store::get(cx);
    let mut environments = vec![(None, tr(t!("environments.none")))];
    environments.extend(
        store
            .environments()
            .iter()
            .map(|item| (Some(item.id.clone()), tr(&item.name))),
    );
    let chosen = store.environment().map(|item| item.id.clone());
    choice(
        "environment",
        t!("environments.label"),
        environments,
        &chosen,
        |id, _, cx| {
            Store::global(cx).update(cx, |store, cx| store.select_environment(id, cx));
        },
    )
}

fn project_menu(project: &Project, projects: Vec<Project>) -> impl IntoElement {
    let (id, name) = (project.id.clone(), project.name.clone());
    Button::new("project")
        .small()
        .ghost()
        .icon(IconName::FolderKanban)
        .dropdown_caret(true)
        .accessibility_label(format!("{}: {name}", t!("projects.label")))
        .label(tr(&name))
        .dropdown_menu(move |menu, _, _| {
            let menu = projects.iter().fold(menu, |menu, item| {
                let chosen = item.id.clone();
                menu.item(
                    PopupMenuItem::new(tr(&item.name))
                        .checked(item.id == id)
                        .on_click(move |_, _, cx| {
                            let chosen = chosen.clone();
                            Store::global(cx)
                                .update(cx, |store, cx| store.select_project(chosen, cx));
                        }),
                )
            });
            let (renamed, old_name) = (id.clone(), name.clone());
            let (deleted, deleted_name) = (id.clone(), name.clone());
            menu.separator()
                .item(
                    PopupMenuItem::new(tr(t!("projects.new")))
                        .on_click(|_, window, cx| new_project(window, cx)),
                )
                .item(
                    PopupMenuItem::new(tr(t!("projects.rename"))).on_click(move |_, window, cx| {
                        rename_project(&renamed, &old_name, window, cx)
                    }),
                )
                .item(
                    PopupMenuItem::new(tr(t!("projects.delete")))
                        .danger()
                        .on_click(move |_, window, cx| {
                            delete_project(&deleted, &deleted_name, window, cx);
                        }),
                )
        })
}

fn new_project(window: &mut Window, cx: &mut App) {
    ask_name(
        t!("projects.new"),
        "",
        t!("common.create"),
        window,
        cx,
        |name, window, cx| {
            let body = json!({"name": name});
            let call = backend::call(cx, move |client| {
                client.post::<Project>("/api/projects", &body)
            });
            act(call, window, cx, |project, _, cx| {
                Store::global(cx).update(cx, |store, cx| store.load_projects(Some(project.id), cx));
            });
        },
    );
}

fn rename_project(id: &str, name: &str, window: &mut Window, cx: &mut App) {
    let path = format!("/api/projects/{id}");
    ask_name(
        t!("projects.rename"),
        name,
        t!("common.rename"),
        window,
        cx,
        move |name, window, cx| {
            let (path, body) = (path.clone(), json!({"name": name}));
            let call = backend::call(cx, move |client| client.patch::<Project>(&path, &body));
            act(call, window, cx, |_, _, cx| {
                Store::global(cx).update(cx, |store, cx| store.load_projects(None, cx));
            });
        },
    );
}

fn delete_project(id: &str, name: &str, window: &mut Window, cx: &mut App) {
    let id = id.to_string();
    confirm(
        t!("projects.delete"),
        t!("projects.delete_text", name = name),
        t!("common.delete"),
        window,
        cx,
        move |window, cx| {
            let (id, path) = (id.clone(), format!("/api/projects/{id}"));
            let call = backend::call(cx, move |client| client.delete(&path));
            act(call, window, cx, move |(), _, cx| {
                Store::global(cx).update(cx, |store, cx| store.project_removed(&id, cx));
            });
        },
    );
}

impl Render for Workspace {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let backdrop = shell::has_backdrop();
        let narrow = window.viewport_size().width < px(WIDE_NAVIGATION);
        let collapsed = narrow || Store::get(cx).navigation_collapsed();
        div()
            .id("workspace")
            .v_flex()
            .size_full()
            .key_context("Workspace")
            .track_focus(&self.focus)
            .on_action(|_: &OpenFiles, _, cx| shell::choose_files(cx))
            .text_color(cx.theme().foreground)
            // Without Mica the frame needs its own color.
            .when(!backdrop, |this| this.bg(cx.theme().sidebar))
            .on_drop(cx.listener(|_, files: &ExternalPaths, _, cx| {
                shell::open_files(files.paths().to_vec(), cx);
            }))
            .child(
                TitleBar::new()
                    .bg(gpui_kit::transparent_black())
                    .border_0()
                    .child(self.title(cx)),
            )
            .child(
                div()
                    .h_flex()
                    .flex_1()
                    .min_h_0()
                    .items_stretch()
                    .child(self.navigation(collapsed))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .rounded_tl(cx.theme().radius_lg)
                            .overflow_hidden()
                            .border_t_1()
                            .border_l_1()
                            .border_color(cx.theme().border)
                            .bg(cx.theme().background)
                            .child(self.content(cx)),
                    ),
            )
            .child(
                StatusBar::new()
                    .left(
                        div()
                            .h_flex()
                            .gap_2()
                            .when(!narrow, |line| {
                                let (icon, label) = if collapsed {
                                    (IconName::PanelLeftOpen, t!("nav.expand"))
                                } else {
                                    (IconName::PanelLeftClose, t!("nav.collapse"))
                                };
                                line.child(icon_button("collapse", icon, label).xsmall().on_click(
                                    |_, _, cx| {
                                        Store::global(cx)
                                            .update(cx, |store, cx| store.toggle_navigation(cx));
                                    },
                                ))
                            })
                            .child(Self::status(cx)),
                    )
                    .right(Self::update_button(cx)),
            )
    }
}
