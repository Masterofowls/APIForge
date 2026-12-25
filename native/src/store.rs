//! What the whole window shares: the project, its collections and environments,
//! the open requests with their unsaved changes, and the answers to them.

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::time::Duration;

use gpui_kit::{App, AppContext as _, Context, Entity, EventEmitter, Global, Subscription, Task};
use rust_i18n::t;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::api::{Collection, Environment, ExecutionResult, Project, RequestSpec, SavedRequest};
use crate::backend::{self, ApiError, Backend, Status};
use crate::spec;

const SAVE_DELAY: Duration = Duration::from_millis(500);

pub type TabId = u64;

#[derive(Clone, Debug, PartialEq)]
pub enum Route {
    Dashboard,
    Requests,
    Environments,
    Runs,
    Run(String),
    History,
    Compare(String, String),
    Settings,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Tab {
    pub id: TabId,
    pub project_id: String,
    pub request_id: Option<String>,
    pub collection_id: Option<String>,
    pub name: String,
    pub saved: Option<RequestSpec>,
    pub draft: RequestSpec,
}

impl Tab {
    pub fn is_dirty(&self) -> bool {
        match (&self.saved, &self.request_id) {
            (Some(saved), _) => *saved != self.draft,
            (None, Some(_)) => true,
            (None, None) => self.draft != RequestSpec::default(),
        }
    }

    pub fn title(&self) -> String {
        if self.name.is_empty() {
            t!("requests.untitled").into_owned()
        } else {
            self.name.clone()
        }
    }
}

/// Kept in `session.json` between starts.
#[derive(Default, Deserialize, Serialize)]
#[serde(default)]
struct Session {
    project: Option<String>,
    /// The chosen environment of each project.
    environments: HashMap<String, String>,
    /// `None` after the last tab of the project was closed.
    active: HashMap<String, Option<TabId>>,
    tabs: Vec<Tab>,
    response_below: bool,
    navigation_collapsed: bool,
}

/// The state of one sent request.
#[derive(Default)]
pub struct Answer {
    pub result: Option<ExecutionResult>,
    pub error: Option<ApiError>,
    /// The entry in the history before this answer, to compare with.
    pub previous: Option<String>,
    /// Dropping it forgets the answer that is still on the way.
    sending: Option<Task<()>>,
    /// Grows with every answer, so that a view knows when to read it again.
    pub revision: u64,
}

impl Answer {
    pub fn is_pending(&self) -> bool {
        self.sending.is_some()
    }
}

pub enum StoreEvent {
    /// The draft was changed outside its editor, which has to read it again.
    DraftReplaced(TabId),
    ProjectChanged,
    /// Collections or environments were loaded again.
    Loaded,
}

pub struct Store {
    session: Session,
    path: PathBuf,
    route: Route,
    projects: Vec<Project>,
    collections: Vec<Collection>,
    environments: Vec<Environment>,
    /// `true` once the lists above belong to the current project.
    loaded: bool,
    error: Option<ApiError>,
    answers: HashMap<TabId, Answer>,
    loading: Task<()>,
    saving: Task<()>,
    _backend: Subscription,
}

struct GlobalStore(Entity<Store>);

impl Global for GlobalStore {}
impl EventEmitter<StoreEvent> for Store {}

pub fn init(path: PathBuf, cx: &mut App) {
    let store = cx.new(|cx| Store::new(path, cx));
    cx.set_global(GlobalStore(store));
}

impl Store {
    pub fn global(cx: &App) -> Entity<Self> {
        cx.global::<GlobalStore>().0.clone()
    }

    pub fn get(cx: &App) -> &Self {
        cx.global::<GlobalStore>().0.read(cx)
    }

    fn new(path: PathBuf, cx: &mut Context<Self>) -> Self {
        let session = read_session(&path);
        let mut ready = false;
        Self {
            session,
            path,
            route: Route::Requests,
            projects: Vec::new(),
            collections: Vec::new(),
            environments: Vec::new(),
            loaded: false,
            error: None,
            answers: HashMap::new(),
            loading: Task::ready(()),
            saving: Task::ready(()),
            _backend: cx.observe(&Backend::global(cx), move |this, backend, cx| {
                let was_ready =
                    std::mem::replace(&mut ready, *backend.read(cx).status() == Status::Ready);
                if ready && !was_ready {
                    this.load_projects(None, cx);
                }
            }),
        }
    }

    // Reading

    pub fn route(&self) -> &Route {
        &self.route
    }

    pub fn projects(&self) -> &[Project] {
        &self.projects
    }

    pub fn project(&self) -> Option<&Project> {
        let id = self.session.project.as_deref()?;
        self.projects.iter().find(|project| project.id == id)
    }

    pub fn project_id(&self) -> Option<&str> {
        self.project().map(|project| project.id.as_str())
    }

    pub fn is_loaded(&self) -> bool {
        self.loaded
    }

    pub fn error(&self) -> Option<&ApiError> {
        self.error.as_ref()
    }

    pub fn collections(&self) -> &[Collection] {
        &self.collections
    }

    pub fn collection(&self, id: &str) -> Option<&Collection> {
        self.collections.iter().find(|item| item.id == id)
    }

    pub fn environments(&self) -> &[Environment] {
        &self.environments
    }

    pub fn environment(&self) -> Option<&Environment> {
        let id = self.session.environments.get(self.project_id()?)?;
        self.environments.iter().find(|item| item.id == *id)
    }

    pub fn tabs(&self) -> impl Iterator<Item = &Tab> {
        let project = self.project_id();
        self.session
            .tabs
            .iter()
            .filter(move |tab| Some(tab.project_id.as_str()) == project)
    }

    pub fn tab(&self, id: TabId) -> Option<&Tab> {
        self.session.tabs.iter().find(|tab| tab.id == id)
    }

    pub fn active(&self) -> Option<&Tab> {
        self.tab((*self.session.active.get(self.project_id()?)?)?)
    }

    pub fn answer(&self, id: TabId) -> Option<&Answer> {
        self.answers.get(&id)
    }

    pub fn response_below(&self) -> bool {
        self.session.response_below
    }

    pub fn navigation_collapsed(&self) -> bool {
        self.session.navigation_collapsed
    }

    /// Variables with their values; secrets stay hidden.
    pub fn variables(&self) -> Vec<(String, String)> {
        let variables = self.environment().map(|item| item.variables.as_slice());
        variables
            .unwrap_or_default()
            .iter()
            .filter(|item| item.enabled)
            .map(|item| {
                let hint = if item.secret {
                    "•••".into()
                } else {
                    item.value.clone().unwrap_or_default()
                };
                (item.key.clone(), hint)
            })
            .collect()
    }

    pub fn missing_variables(&self, tab: &Tab) -> Vec<String> {
        let variables = self.environment().map(|item| item.variables.as_slice());
        let known: HashSet<&str> = variables
            .unwrap_or_default()
            .iter()
            .filter(|item| item.enabled)
            .map(|item| item.key.as_str())
            .collect();
        spec::missing_variables(&tab.draft, &known)
    }

    /// What `/execute` and `/preview` expect.
    pub fn request_body(&self, tab: &Tab) -> Value {
        json!({
            "project_id": tab.project_id,
            "environment_id": self.environment().map(|item| &item.id),
            "collection_id": tab.collection_id,
            "request_name": tab.name,
            "spec": tab.draft,
        })
    }

    // Projects

    pub fn go(&mut self, route: Route, cx: &mut Context<Self>) {
        self.route = route;
        cx.notify();
    }

    /// Reads the projects and shows `select`, or the one used last.
    pub fn load_projects(&mut self, select: Option<String>, cx: &mut Context<Self>) {
        let default_name = t!("projects.default_name").into_owned();
        let load = backend::call(cx, move |client| {
            let mut projects: Vec<Project> = client.get("/api/projects")?;
            if projects.is_empty() {
                projects
                    .push(client.post("/api/projects/default", &json!({"name": default_name}))?);
            }
            Ok(projects)
        });
        self.loading = cx.spawn(async move |this, cx| {
            let result = load.await;
            let _ = this.update(cx, |this, cx| match result {
                Ok(projects) => {
                    this.projects = projects;
                    let known = |id: &String| this.projects.iter().any(|item| item.id == *id);
                    let id = select
                        .filter(known)
                        .or_else(|| this.session.project.clone().filter(known))
                        .unwrap_or_else(|| this.projects[0].id.clone());
                    this.select_project(id, cx);
                }
                Err(error) => this.fail(error, cx),
            });
        });
    }

    pub fn select_project(&mut self, id: String, cx: &mut Context<Self>) {
        let changed = self.session.project.as_ref() != Some(&id) || !self.loaded;
        if changed {
            self.collections.clear();
            self.environments.clear();
            self.loaded = false;
        }
        self.session.project = Some(id.clone());
        // A project that was never opened starts with an empty request.
        if !self.session.active.contains_key(&id) {
            self.new_tab(String::new(), None, RequestSpec::default(), cx);
        }
        if changed {
            if matches!(self.route, Route::Run(_) | Route::Compare(..)) {
                self.route = Route::Requests;
            }
            cx.emit(StoreEvent::ProjectChanged);
        }
        self.changed(cx);
        self.refresh(cx);
    }

    pub fn project_removed(&mut self, id: &str, cx: &mut Context<Self>) {
        self.session.tabs.retain(|tab| tab.project_id != id);
        self.session.active.remove(id);
        self.session.environments.remove(id);
        if self.session.project.as_deref() == Some(id) {
            self.session.project = None;
        }
        self.load_projects(None, cx);
    }

    /// Reads the collections and environments of the project again.
    pub fn refresh(&mut self, cx: &mut Context<Self>) {
        let Some(id) = self.project_id().map(str::to_string) else {
            return;
        };
        let load = backend::call(cx, move |client| {
            let collections: Vec<Collection> =
                client.get(&format!("/api/projects/{id}/collections"))?;
            let environments: Vec<Environment> =
                client.get(&format!("/api/projects/{id}/environments"))?;
            Ok((collections, environments))
        });
        self.loading = cx.spawn(async move |this, cx| {
            let result = load.await;
            let _ = this.update(cx, |this, cx| match result {
                Ok((collections, environments)) => {
                    this.collections = collections;
                    this.environments = environments;
                    this.loaded = true;
                    this.error = None;
                    this.forget_deleted_requests();
                    cx.emit(StoreEvent::Loaded);
                    this.changed(cx);
                }
                Err(error) => this.fail(error, cx),
            });
        });
    }

    fn fail(&mut self, error: ApiError, cx: &mut Context<Self>) {
        self.error = Some(error);
        cx.notify();
    }

    /// Open tabs stay as unsaved drafts, so deleting a request never loses edits.
    fn forget_deleted_requests(&mut self) {
        let project = self.session.project.clone();
        let requests: HashMap<&str, (&str, &str)> = self
            .collections
            .iter()
            .flat_map(|item| &item.requests)
            .map(|item| {
                (
                    item.id.as_str(),
                    (item.collection_id.as_str(), item.name.as_str()),
                )
            })
            .collect();
        let collections: HashSet<&str> = self
            .collections
            .iter()
            .map(|item| item.id.as_str())
            .collect();
        for tab in &mut self.session.tabs {
            if Some(&tab.project_id) != project.as_ref() {
                continue;
            }
            let found = tab.request_id.as_deref().map(|id| requests.get(id));
            match found {
                Some(Some((collection, name))) => {
                    tab.collection_id = Some((*collection).into());
                    tab.name = (*name).into();
                }
                Some(None) => {
                    tab.request_id = None;
                    tab.collection_id = None;
                    tab.saved = None;
                }
                None => {
                    if let Some(id) = &tab.collection_id
                        && !collections.contains(id.as_str())
                    {
                        tab.collection_id = None;
                    }
                }
            }
        }
    }

    pub fn select_environment(&mut self, id: Option<String>, cx: &mut Context<Self>) {
        let Some(project) = self.project_id().map(str::to_string) else {
            return;
        };
        match id {
            Some(id) => self.session.environments.insert(project, id),
            None => self.session.environments.remove(&project),
        };
        self.changed(cx);
    }

    /// Shows a request where it was dropped until the backend confirms the move.
    pub fn move_request(
        &mut self,
        id: &str,
        collection: &str,
        position: usize,
        cx: &mut Context<Self>,
    ) {
        let taken = self.collections.iter_mut().find_map(|item| {
            let index = item.requests.iter().position(|row| row.id == id)?;
            Some(item.requests.remove(index))
        });
        let target = self
            .collections
            .iter_mut()
            .find(|item| item.id == collection);
        if let (Some(mut request), Some(target)) = (taken, target) {
            request.collection_id = collection.into();
            let position = position.min(target.requests.len());
            target.requests.insert(position, request);
        }
        cx.notify();
    }

    pub fn move_collection(&mut self, id: &str, before: usize, cx: &mut Context<Self>) {
        if let Some(from) = self.collections.iter().position(|item| item.id == id) {
            let collection = self.collections.remove(from);
            let to = before.min(self.collections.len());
            self.collections.insert(to, collection);
        }
        cx.notify();
    }

    // Tabs

    pub fn open_request(&mut self, request: SavedRequest, cx: &mut Context<Self>) {
        let existing = self
            .session
            .tabs
            .iter()
            .find(|tab| tab.request_id.as_ref() == Some(&request.id))
            .map(|tab| tab.id);
        if let Some(id) = existing {
            self.activate(id, cx);
        } else {
            self.new_tab(
                request.name,
                Some(request.collection_id),
                request.spec.clone(),
                cx,
            );
            if let Some(tab) = self.session.tabs.last_mut() {
                tab.request_id = Some(request.id);
                tab.saved = Some(request.spec);
            }
        }
        self.go(Route::Requests, cx);
    }

    pub fn new_draft(
        &mut self,
        name: impl Into<String>,
        collection: Option<String>,
        spec: RequestSpec,
        cx: &mut Context<Self>,
    ) {
        self.new_tab(name.into(), collection, spec, cx);
        self.go(Route::Requests, cx);
    }

    fn new_tab(
        &mut self,
        name: String,
        collection_id: Option<String>,
        draft: RequestSpec,
        cx: &mut Context<Self>,
    ) {
        let Some(project_id) = self.session.project.clone() else {
            return;
        };
        let id = self
            .session
            .tabs
            .iter()
            .map(|tab| tab.id)
            .max()
            .unwrap_or(0)
            + 1;
        self.session.tabs.push(Tab {
            id,
            project_id: project_id.clone(),
            request_id: None,
            collection_id,
            name,
            saved: None,
            draft,
        });
        self.session.active.insert(project_id, Some(id));
        self.changed(cx);
    }

    pub fn activate(&mut self, id: TabId, cx: &mut Context<Self>) {
        if let Some(project) = self.tab(id).map(|tab| tab.project_id.clone()) {
            self.session.active.insert(project, Some(id));
            self.changed(cx);
        }
    }

    pub fn close(&mut self, id: TabId, cx: &mut Context<Self>) {
        let Some(project) = self.tab(id).map(|tab| tab.project_id.clone()) else {
            return;
        };
        let siblings: Vec<TabId> = self
            .session
            .tabs
            .iter()
            .filter(|tab| tab.project_id == project)
            .map(|tab| tab.id)
            .collect();
        if self.session.active.get(&project) == Some(&Some(id)) {
            let index = siblings.iter().position(|item| *item == id).unwrap_or(0);
            let next = siblings
                .get(index + 1)
                .or(siblings[..index].last())
                .copied();
            self.session.active.insert(project, next);
        }
        self.session.tabs.retain(|tab| tab.id != id);
        self.answers.remove(&id);
        self.changed(cx);
    }

    /// Both positions count only the tabs of the project.
    pub fn move_tab(&mut self, from: usize, to: usize, cx: &mut Context<Self>) {
        let ids: Vec<TabId> = self.tabs().map(|tab| tab.id).collect();
        let place =
            |id: Option<&TabId>| self.session.tabs.iter().position(|tab| Some(&tab.id) == id);
        if let (Some(from), Some(to)) = (place(ids.get(from)), place(ids.get(to))) {
            let tab = self.session.tabs.remove(from);
            self.session.tabs.insert(to, tab);
            self.changed(cx);
        }
    }

    /// For the editor of the tab: it already shows what it writes.
    pub fn edit(
        &mut self,
        id: TabId,
        change: impl FnOnce(&mut RequestSpec),
        cx: &mut Context<Self>,
    ) {
        if let Some(tab) = self.session.tabs.iter_mut().find(|tab| tab.id == id) {
            change(&mut tab.draft);
            self.changed(cx);
        }
    }

    /// For changes from elsewhere: the editor of the tab starts over.
    pub fn replace_draft(&mut self, id: TabId, draft: RequestSpec, cx: &mut Context<Self>) {
        self.edit(id, |spec| *spec = draft, cx);
        cx.emit(StoreEvent::DraftReplaced(id));
    }

    /// `sent` is the draft at the moment of saving: later edits must survive.
    pub fn tab_saved(
        &mut self,
        id: TabId,
        sent: &RequestSpec,
        request: SavedRequest,
        cx: &mut Context<Self>,
    ) {
        let Some(tab) = self.session.tabs.iter_mut().find(|tab| tab.id == id) else {
            return;
        };
        let replaced = tab.draft == *sent && tab.draft != request.spec;
        if replaced {
            tab.draft = request.spec.clone();
        }
        tab.saved = Some(request.spec);
        tab.request_id = Some(request.id);
        tab.collection_id = Some(request.collection_id);
        tab.name = request.name;
        if replaced {
            cx.emit(StoreEvent::DraftReplaced(id));
        }
        self.changed(cx);
        self.refresh(cx);
    }

    /// The backend has renamed the variable in the saved requests already.
    pub fn variable_renamed(&mut self, old: &str, new: &str, cx: &mut Context<Self>) {
        let project = self.session.project.clone();
        for tab in &mut self.session.tabs {
            if Some(&tab.project_id) != project.as_ref() {
                continue;
            }
            let before = tab.draft.clone();
            spec::rename_variable(&mut tab.draft, old, new);
            if let Some(saved) = &mut tab.saved {
                spec::rename_variable(saved, old, new);
            }
            if tab.draft != before {
                cx.emit(StoreEvent::DraftReplaced(tab.id));
            }
        }
        self.changed(cx);
    }

    pub fn toggle_navigation(&mut self, cx: &mut Context<Self>) {
        self.session.navigation_collapsed = !self.session.navigation_collapsed;
        self.changed(cx);
    }

    pub fn toggle_layout(&mut self, cx: &mut Context<Self>) {
        self.session.response_below = !self.session.response_below;
        self.changed(cx);
    }

    // Sending

    pub fn send(&mut self, id: TabId, cx: &mut Context<Self>) {
        let Some(tab) = self.tab(id) else {
            return;
        };
        let pending = self.answers.get(&id).is_some_and(Answer::is_pending);
        if pending || tab.draft.url.trim().is_empty() {
            return;
        }
        let body = self.request_body(tab);
        let call = backend::call(cx, move |client| {
            client.post_slow::<ExecutionResult>("/api/execute", &body)
        });
        let sending = cx.spawn(async move |this, cx| {
            let result = call.await;
            let _ = this.update(cx, |this, cx| {
                let Some(answer) = this.answers.get_mut(&id) else {
                    return;
                };
                let last = answer.result.take();
                if let Some(entry) = last.and_then(|last| last.history_id) {
                    answer.previous = Some(entry);
                }
                answer.sending = None;
                answer.revision += 1;
                match result {
                    Ok(result) => (answer.result, answer.error) = (Some(result), None),
                    Err(error) => answer.error = Some(error),
                }
                cx.notify();
            });
        });
        self.answers.entry(id).or_default().sending = Some(sending);
        cx.notify();
    }

    /// The backend finishes the request on its own; its answer is not shown.
    pub fn stop(&mut self, id: TabId, cx: &mut Context<Self>) {
        if let Some(answer) = self.answers.get_mut(&id) {
            answer.sending = None;
        }
        cx.notify();
    }

    // Keeping

    fn changed(&mut self, cx: &mut Context<Self>) {
        self.saving = cx.spawn(async move |this, cx| {
            cx.background_executor().timer(SAVE_DELAY).await;
            let Ok((path, json)) = this.update(cx, |this, _| this.snapshot()) else {
                return;
            };
            cx.background_spawn(async move { write_session(&path, &json) })
                .await;
        });
        cx.notify();
    }

    fn snapshot(&self) -> (PathBuf, String) {
        let json = serde_json::to_string(&self.session).unwrap_or_default();
        (self.path.clone(), json)
    }

    pub fn save_now(&mut self) {
        self.saving = Task::ready(());
        let (path, json) = self.snapshot();
        write_session(&path, &json);
    }
}

fn read_session(path: &std::path::Path) -> Session {
    let Ok(source) = std::fs::read_to_string(path) else {
        return Session::default();
    };
    serde_json::from_str(&source).unwrap_or_else(|error| {
        // The broken file is kept, because it may hold unsaved requests.
        log::error!("{}: {error}", path.display());
        let _ = std::fs::rename(path, path.with_extension("broken.json"));
        Session::default()
    })
}

fn write_session(path: &std::path::Path, json: &str) {
    let temporary = path.with_extension("json.tmp");
    let written = std::fs::write(&temporary, json).and_then(|()| std::fs::rename(&temporary, path));
    if let Err(error) = written {
        log::error!("{}: {error}", path.display());
    }
}

#[cfg(test)]
mod tests {
    use gpui_kit::TestAppContext;

    use super::*;
    use crate::testing::TempDir;

    fn store(folder: &TempDir, cx: &mut TestAppContext) -> Entity<Store> {
        cx.update(|cx| {
            crate::shell::init_for_tests(folder.path(), "", cx);
            let store = Store::global(cx);
            store.update(cx, |store, _| {
                store.projects = vec![Project {
                    id: "p".into(),
                    name: "P".into(),
                }];
                store.session.project = Some("p".into());
            });
            store
        })
    }

    fn spec(url: &str) -> RequestSpec {
        RequestSpec {
            url: url.into(),
            ..RequestSpec::default()
        }
    }

    fn request(url: &str) -> SavedRequest {
        SavedRequest {
            id: "r".into(),
            collection_id: "c".into(),
            name: "R".into(),
            spec: spec(url),
        }
    }

    fn collection(requests: &[&str]) -> Collection {
        Collection {
            id: "c".into(),
            name: "C".into(),
            auth: None,
            color: None,
            icon: None,
            requests: requests
                .iter()
                .map(|id| crate::api::RequestSummary {
                    id: (*id).into(),
                    collection_id: "c".into(),
                    name: "R2".into(),
                    method: "GET".into(),
                })
                .collect(),
        }
    }

    #[gpui_kit::test]
    fn closing_a_tab_shows_its_neighbour(cx: &mut TestAppContext) {
        let folder = TempDir::new();
        store(&folder, cx).update(cx, |store, cx| {
            for name in ["a", "b", "c"] {
                store.new_draft(name, None, RequestSpec::default(), cx);
            }
            let name = |store: &Store| store.active().map(|tab| tab.name.clone());
            store.activate(2, cx);
            store.close(2, cx);
            assert_eq!(name(store).as_deref(), Some("c"));
            store.close(3, cx);
            assert_eq!(name(store).as_deref(), Some("a"));
            store.close(1, cx);
            assert_eq!(name(store), None);
        });
    }

    #[gpui_kit::test]
    fn an_edit_during_saving_survives(cx: &mut TestAppContext) {
        let folder = TempDir::new();
        store(&folder, cx).update(cx, |store, cx| {
            store.new_draft("", None, spec("one"), cx);
            store.edit(1, |spec| spec.url = "two".into(), cx);
            store.tab_saved(1, &spec("one"), request("one"), cx);
            let tab = store.active().unwrap();
            assert_eq!(tab.draft.url, "two");
            assert!(tab.is_dirty());
            store.tab_saved(1, &spec("two"), request("two"), cx);
            assert!(!store.active().unwrap().is_dirty());
        });
    }

    #[gpui_kit::test]
    fn a_deleted_request_becomes_a_draft(cx: &mut TestAppContext) {
        let folder = TempDir::new();
        store(&folder, cx).update(cx, |store, cx| {
            store.open_request(request("one"), cx);
            store.open_request(request("one"), cx);
            assert_eq!(store.tabs().count(), 1, "a request opens once");
            store.collections = vec![collection(&["r"])];
            store.forget_deleted_requests();
            assert_eq!(store.active().unwrap().name, "R2", "renamed elsewhere");
            assert!(!store.active().unwrap().is_dirty());
            store.collections = vec![collection(&[])];
            store.forget_deleted_requests();
            let tab = store.active().unwrap();
            assert_eq!((&tab.request_id, tab.is_dirty()), (&None, true));
            assert_eq!(tab.draft.url, "one");
        });
    }

    #[gpui_kit::test]
    fn the_session_is_written_and_a_broken_one_is_kept(cx: &mut TestAppContext) {
        let folder = TempDir::new();
        store(&folder, cx).update(cx, |store, cx| {
            store.new_draft("kept", None, spec("{{host}}"), cx);
            store.save_now();
        });
        let path = folder.path().join("session.json");
        let session = read_session(&path);
        assert_eq!(session.tabs[0].draft.url, "{{host}}");
        assert_eq!(session.active["p"], Some(1));

        std::fs::write(&path, "{").unwrap();
        assert!(read_session(&path).tabs.is_empty());
        assert!(folder.path().join("session.broken.json").exists());
    }
}
