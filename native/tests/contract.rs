//! Starts the real backend the way the app does and reads every answer into
//! the types of the app. Needs uv; run with `./dev.ps1 contract`.

use std::io::{Read as _, Write as _};
use std::net::{Ipv4Addr, TcpListener};
use std::time::Duration;

use app::api::{
    Collection, CurlResult, Dashboard, Environment, ExecutionResult, Filtered, HistoryDetail,
    HistoryItem, ImportResult, Page, Preview, Project, RequestSpec, RunDetail, RunStatus,
    RunSummary, SavedRequest, StoredFile,
};
use app::backend::{ApiError, Client, Supervisor, Update};
use app::config::Config;
use app::shell::paths::Paths;
use futures::StreamExt as _;
use futures::channel::mpsc::unbounded;
use futures::executor::block_on;
use serde_json::{Value, json};

const DOCUMENT: &str = r#"{"id": 7, "name": "Проверка", "tags": ["a", "b"]}"#;

/// The server that the requests of the test go to.
fn target() -> String {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let address = listener.local_addr().unwrap();
    std::thread::spawn(move || {
        for mut stream in listener.incoming().flatten() {
            let _ = stream.read(&mut [0; 4096]);
            let _ = write!(
                stream,
                "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{DOCUMENT}",
                DOCUMENT.len()
            );
        }
    });
    format!("http://{address}")
}

struct Backend {
    client: Client,
    root: std::path::PathBuf,
    supervisor: Option<Supervisor>,
}

impl Drop for Backend {
    fn drop(&mut self) {
        self.supervisor.take();
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

fn start(name: &str) -> Backend {
    let root = std::env::temp_dir().join(format!("apiforge-{name}-{}", std::process::id()));
    let paths = Paths::at(root.clone()).unwrap();
    let (sender, mut updates) = unbounded();
    let supervisor = Supervisor::start(Config::load().unwrap().backend, paths, sender);
    match block_on(updates.next()) {
        Some(Update::Ready(client)) => Backend {
            client,
            root,
            supervisor: Some(supervisor),
        },
        Some(Update::Failed(reason)) => panic!("{reason}"),
        _ => panic!("no answer"),
    }
}

fn project(client: &Client) -> Project {
    client
        .post("/api/projects/default", &json!({"name": "Проект"}))
        .unwrap()
}

fn spec(url: &str) -> RequestSpec {
    let mut spec: RequestSpec = serde_json::from_value(json!({
        "url": url,
        "auth": {"type": "bearer", "token": "{{token}}"},
    }))
    .unwrap();
    spec.assertions = serde_json::from_value(json!([
        {"type": "status", "operator": "equals", "expected": "200", "enabled": true},
        {"type": "json_path", "target": "$.id", "operator": "equals", "expected": "8", "enabled": true},
    ]))
    .unwrap();
    spec
}

#[test]
#[ignore = "needs uv"]
fn a_stranger_is_refused_and_the_process_ends_with_the_app() {
    let mut backend = start("stranger");
    let stranger = Client::new(backend.client.base(), "guess");
    assert!(matches!(
        stranger.get::<Value>("/api/projects"),
        Err(ApiError::Refused {
            status: 401 | 403,
            ..
        })
    ));
    backend.supervisor.take();
    assert!(!backend.client.healthy("/api/health"));
}

#[test]
#[ignore = "needs uv"]
fn a_request_goes_from_the_collection_to_the_history() {
    let backend = start("request");
    let client = &backend.client;
    let project = project(client);
    let environment: Environment = client
        .post(
            "/api/environments",
            &json!({"project_id": project.id, "name": "Local"}),
        )
        .unwrap();
    let environment: Environment = client
        .patch(
            &format!("/api/environments/{}", environment.id),
            &json!({"name": "Local", "variables": [
                {"key": "host", "value": target(), "secret": false, "enabled": true},
                {"key": "token", "value": "s3cret", "secret": true, "enabled": true},
            ]}),
        )
        .unwrap();
    let token = &environment.variables[1];
    assert_eq!((token.value.as_ref(), token.has_value), (None, true));

    let collection: Collection = client
        .post(
            "/api/collections",
            &json!({"project_id": project.id, "name": "Заказы"}),
        )
        .unwrap();
    let sent = spec("{{host}}/orders");
    let request: SavedRequest = client
        .post(
            "/api/requests",
            &json!({"collection_id": collection.id, "name": "Список", "spec": sent}),
        )
        .unwrap();
    assert_eq!(request.spec, sent, "saving must not change the request");

    let body = json!({
        "project_id": project.id,
        "environment_id": environment.id,
        "collection_id": collection.id,
        "request_name": request.name,
        "spec": request.spec,
    });
    let result: ExecutionResult = client.post("/api/execute", &body).unwrap();
    assert!(result.error.is_none(), "{:?}", result.error);
    assert_eq!((result.status_code, result.body.as_str()), (200, DOCUMENT));
    let passed: Vec<_> = result.assertions.iter().map(|check| check.passed).collect();
    assert_eq!(passed, [true, false]);

    let filtered: Filtered = client
        .post(
            "/api/response/filter",
            &json!({"path": "$.tags[1]", "body": result.body}),
        )
        .unwrap();
    assert!(filtered.result.unwrap().contains('b'));

    let mut body = body;
    body["show_secrets"] = false.into();
    body.as_object_mut().unwrap().remove("request_name");
    let preview: Preview = client.post("/api/preview", &body).unwrap();
    assert!(preview.has_secrets && !preview.code.curl.contains("s3cret"));

    let history: Page<HistoryItem> = client
        .get(&format!(
            "/api/projects/{}/history?search=orders&limit=50&offset=0",
            project.id
        ))
        .unwrap();
    assert_eq!(history.total, 1);
    let entry: HistoryDetail = client
        .get(&format!("/api/history/{}", history.items[0].id))
        .unwrap();
    assert_eq!(entry.response.unwrap().body, DOCUMENT);

    let run: RunSummary = client
        .post(
            &format!("/api/collections/{}/runs", collection.id),
            &json!({"environment_id": environment.id}),
        )
        .unwrap();
    let run = loop {
        let run: RunDetail = client.get(&format!("/api/runs/{}", run.id)).unwrap();
        if run.summary.status != RunStatus::Running {
            break run;
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    assert_eq!(run.summary.status, RunStatus::Failed);
    assert_eq!(run.results.len(), 1);

    let dashboard: Dashboard = client
        .get(&format!("/api/projects/{}/dashboard", project.id))
        .unwrap();
    assert_eq!((dashboard.requests, dashboard.runs), (2, 1));
    assert_eq!(dashboard.days.len(), 14);
}

#[test]
#[ignore = "needs uv"]
fn collections_are_moved_imported_and_restored() {
    let backend = start("import");
    let client = &backend.client;
    let project = project(client);
    let make = |name: &str| -> Collection {
        client
            .post(
                "/api/collections",
                &json!({"project_id": project.id, "name": name}),
            )
            .unwrap()
    };
    let (first, second) = (make("Первая"), make("Вторая"));
    let request: SavedRequest = client
        .post(
            "/api/requests",
            &json!({"collection_id": first.id, "name": "A", "spec": spec("https://x.dev")}),
        )
        .unwrap();
    client
        .put::<Value>(
            &format!("/api/projects/{}/collection-order", project.id),
            &json!({"collection_ids": [second.id, first.id]}),
        )
        .unwrap();
    client
        .patch::<Value>(
            &format!("/api/requests/{}", request.id),
            &json!({"collection_id": second.id, "position": 0}),
        )
        .unwrap();
    client
        .patch::<Collection>(
            &format!("/api/collections/{}", second.id),
            &json!({"color": "teal", "icon": "bolt"}),
        )
        .unwrap();
    client
        .post::<Value>(
            &format!("/api/projects/{}/variables/rename", project.id),
            &json!({"old_key": "token", "new_key": "key"}),
        )
        .unwrap();
    let list = || -> Vec<Collection> {
        client
            .get(&format!("/api/projects/{}/collections", project.id))
            .unwrap()
    };
    let names: Vec<_> = list().into_iter().map(|item| item.name).collect();
    assert_eq!(names, ["Вторая", "Первая"]);
    assert_eq!(list()[0].requests[0].name, "A");

    let exported: Value = client
        .get(&format!("/api/collections/{}/export/postman", second.id))
        .unwrap();
    let imported: ImportResult = client
        .post(
            &format!("/api/projects/{}/import", project.id),
            &json!({"content": exported.to_string()}),
        )
        .unwrap();
    assert_eq!(imported.requests, 1);

    let curl: CurlResult = client
        .post(
            "/api/curl/parse",
            &json!({"command": "curl -X DELETE https://x.dev/1"}),
        )
        .unwrap();
    assert_eq!(curl.spec.method, "DELETE");

    let file = backend.root.join("copy.apiforge");
    client.download("/api/backup?secrets=false", &file).unwrap();
    let restored: Vec<Project> = client.upload("/api/backup/restore", &file).unwrap();
    assert_eq!(restored.len(), 1);

    let text = backend.root.join("заметка.txt");
    std::fs::write(&text, "привет").unwrap();
    let stored: StoredFile = client.upload("/api/files", &text).unwrap();
    assert_eq!(stored.name, "заметка.txt");
}
