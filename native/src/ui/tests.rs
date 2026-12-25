//! The real screens in a window without a display. See
//! https://gpui-kit.com/docs/testing.md for the helpers.

use std::net::{Ipv4Addr, TcpListener};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use gpui_kit::component::WindowExt as _;
use gpui_kit::test::TestWindowExt as _;
use gpui_kit::{AnyWindowHandle, AppContext as _, ElementId, TestAppContext, WindowOptions};
use serde_json::{Value, json};

use super::Workspace;
use crate::shell;
use crate::shell::settings::{Language, SettingsFile, ThemeChoice};
use crate::store::Store;
use crate::testing::{TempDir, language, serve};

async fn open(folder: &TempDir, backend: &str, cx: &mut TestAppContext) -> AnyWindowHandle {
    cx.update(|cx| shell::init_for_tests(folder.path(), backend, cx));
    let opening = cx.update(|cx| {
        gpui_kit::open_window(WindowOptions::default(), cx, |window, cx| {
            cx.new(|cx| Workspace::new(window, cx))
        })
    });
    let (window, _) = opening.await.unwrap();
    cx.update_window(window, |_, window, cx| window.render_frame(cx))
        .unwrap();
    window
}

/// GPUI Kit extends the id of a sidebar item with the position of its group.
fn nav(id: &'static str) -> ElementId {
    ElementId::NamedChild(Arc::new(id.into()), "0".into())
}

/// Typed text reaches the store when the update ends, so a shortcut needs its
/// own one.
fn press(window: AnyWindowHandle, keys: &str, cx: &mut TestAppContext) {
    cx.update_window(window, |_, window, cx| {
        window.render_frame(cx);
        window.press(keys, cx);
    })
    .unwrap();
}

/// The backend answers from real threads, so the test clock cannot help here.
fn wait_until(
    window: AnyWindowHandle,
    cx: &mut TestAppContext,
    mut done: impl FnMut(&mut gpui_kit::Window) -> bool,
) {
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        cx.run_until_parked();
        let finished = cx
            .update_window(window, |_, window, cx| {
                window.render_frame(cx);
                done(window)
            })
            .unwrap();
        if finished {
            return;
        }
        assert!(
            Instant::now() < deadline,
            "the screen did not change: {:?}",
            cx.read(|cx| Store::get(cx).error().map(ToString::to_string))
        );
        thread::sleep(Duration::from_millis(20));
    }
}

/// One project with one collection, and an answer to every request.
struct Fake {
    url: String,
    requests: Arc<Mutex<Vec<String>>>,
}

impl Fake {
    fn start() -> Self {
        let port = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .and_then(|listener| listener.local_addr())
            .unwrap()
            .port();
        let requests = Arc::new(Mutex::new(Vec::new()));
        let seen = requests.clone();
        thread::spawn(move || {
            serve(port, |request| {
                seen.lock().unwrap().push(request.into());
                let line = request.split(" HTTP/").next().unwrap_or_default();
                ("200 OK", answer(line).to_string())
            });
        });
        Self {
            url: format!("http://127.0.0.1:{port}"),
            requests,
        }
    }

    /// The body of the last request that starts with `line`.
    fn body(&self, line: &str) -> Option<Value> {
        let requests = self.requests.lock().unwrap();
        let request = requests.iter().rfind(|request| request.starts_with(line))?;
        serde_json::from_str(request.split("\r\n\r\n").nth(1)?).ok()
    }
}

fn answer(line: &str) -> Value {
    let request = json!({
        "id": "r1", "collection_id": "c1", "name": "Orders", "method": "GET",
        "spec": {"url": "https://x.dev/orders"},
    });
    match line.split('?').next().unwrap_or_default() {
        "GET /api/projects" => json!([{"id": "p1", "name": "Shop"}]),
        "GET /api/projects/p1/collections" => json!([{
            "id": "c1", "name": "Main", "auth": null, "color": null, "icon": null,
            "requests": [request],
        }]),
        "GET /api/projects/p1/environments" => json!([{
            "id": "e1", "name": "Test",
            "variables": [
                {"id": "v1", "key": "host", "value": "x.dev", "has_value": true,
                 "secret": false, "enabled": true},
                {"id": "v2", "key": "token", "value": null, "has_value": true,
                 "secret": true, "enabled": true},
            ],
        }]),
        "GET /api/requests/r1" | "PATCH /api/requests/r1" => request,
        "POST /api/execute" => json!({
            "url": "https://x.dev/orders", "status_code": 200, "reason": "OK",
            "headers": [["Content-Type", "application/json"]], "body": "{\"id\":1}",
            "body_encoding": "text", "truncated": null, "size": 8, "duration_ms": 12.5,
            "error": null, "assertions": [], "history_id": "h1",
        }),
        "GET /api/projects/p1/history" | "GET /api/projects/p1/runs" => {
            json!({"items": [], "total": 0})
        }
        "GET /api/projects/p1/dashboard" => json!({
            "requests": 0, "succeeded": 0, "average_ms": null, "runs": 0, "runs_passed": 0,
            "days": [], "recent_runs": [],
        }),
        "PATCH /api/environments/e1" => json!({"id": "e1", "name": "Test", "variables": []}),
        _ => json!({}),
    }
}

async fn open_with(folder: &TempDir, fake: &Fake, cx: &mut TestAppContext) -> AnyWindowHandle {
    cx.executor().allow_parking();
    let window = open(folder, &fake.url, cx).await;
    wait_until(window, cx, |window| window.try_find("request-r1").is_some());
    window
}

#[gpui_kit::test]
async fn navigation_opens_every_screen(cx: &mut TestAppContext) {
    let (folder, fake) = (TempDir::new(), Fake::start());
    let window = open_with(&folder, &fake, cx).await;
    for (id, screen) in [
        ("dashboard", "to-requests"),
        ("environments", "environment-name"),
        ("runs", "start-run"),
        ("history", "clear-history"),
        ("settings", "autostart"),
        ("requests", "url"),
    ] {
        cx.update_window(window, |_, window, cx| window.click(nav(id), cx))
            .unwrap();
        wait_until(window, cx, |window| window.try_find(screen).is_some());
    }
}

#[gpui_kit::test]
async fn a_new_request_is_sent_with_the_shortcut(cx: &mut TestAppContext) {
    let (folder, fake) = (TempDir::new(), Fake::start());
    let window = open_with(&folder, &fake, cx).await;
    cx.update_window(window, |_, window, cx| {
        window.click("url", cx);
        window.input("https://x.dev/orders", cx);
    })
    .unwrap();
    press(window, "ctrl-enter", cx);
    wait_until(window, cx, |window| window.try_find("status").is_some());
    let body = fake.body("POST /api/execute").unwrap();
    assert_eq!(body["project_id"], "p1");
    assert_eq!(body["spec"]["url"], "https://x.dev/orders");
}

#[gpui_kit::test]
async fn a_saved_request_is_opened_changed_and_saved(cx: &mut TestAppContext) {
    let (folder, fake) = (TempDir::new(), Fake::start());
    let window = open_with(&folder, &fake, cx).await;
    cx.update_window(window, |_, window, cx| window.click("request-r1", cx))
        .unwrap();
    wait_until(window, cx, |window| {
        window
            .try_find("url")
            .and_then(|url| url.value().map(str::to_string))
            == Some("https://x.dev/orders".into())
    });
    cx.update_window(window, |_, window, cx| {
        window.click("url", cx);
        window.press("end", cx);
        window.input("/7", cx);
    })
    .unwrap();
    assert!(cx.read(|cx| Store::get(cx).active().unwrap().is_dirty()));
    press(window, "ctrl-s", cx);
    wait_until(window, cx, |_| {
        fake.body("PATCH /api/requests/r1").is_some()
    });
    let body = fake.body("PATCH /api/requests/r1").unwrap();
    assert_eq!(body["spec"]["url"], "https://x.dev/orders/7");
}

#[gpui_kit::test]
async fn a_changed_tab_asks_before_it_is_closed(cx: &mut TestAppContext) {
    let (folder, fake) = (TempDir::new(), Fake::start());
    let window = open_with(&folder, &fake, cx).await;
    cx.update_window(window, |_, window, cx| {
        window.click("url", cx);
        window.input("https://x.dev", cx);
    })
    .unwrap();
    press(window, "ctrl-w", cx);
    cx.update_window(window, |_, window, cx| {
        assert!(window.has_active_dialog(cx));
        assert_eq!(Store::get(cx).tabs().count(), 1);
    })
    .unwrap();
}

#[gpui_kit::test]
async fn a_kept_secret_is_not_sent_back(cx: &mut TestAppContext) {
    let (folder, fake) = (TempDir::new(), Fake::start());
    let window = open_with(&folder, &fake, cx).await;
    cx.update_window(window, |_, window, cx| {
        window.click(nav("environments"), cx)
    })
    .unwrap();
    wait_until(window, cx, |window| {
        window.try_find(("value", 0usize)).is_some()
    });
    cx.update_window(window, |_, window, cx| {
        assert_eq!(window.find("save-environment").disabled(), Some(true));
        window.click(("value", 0usize), cx);
        window.press("end", cx);
        window.input(":8080", cx);
        window.click("save-environment", cx);
    })
    .unwrap();
    wait_until(window, cx, |_| {
        fake.body("PATCH /api/environments/e1").is_some()
    });
    let body = fake.body("PATCH /api/environments/e1").unwrap();
    assert_eq!(body["variables"][0]["value"], "x.dev:8080");
    assert_eq!(body["variables"][1]["value"], Value::Null);
}

// Each test polls its future on its own thread, so the lock cannot block it.
#[allow(clippy::await_holding_lock)]
#[gpui_kit::test]
async fn settings_are_applied_and_saved(cx: &mut TestAppContext) {
    let _guard = language("en");
    let folder = TempDir::new();
    let window = open(&folder, "", cx).await;
    cx.update_window(window, |_, window, cx| {
        shell::change_settings(window, cx, |settings| {
            settings.theme = ThemeChoice::Dark;
            settings.language = Language::Ru;
        })
        .unwrap();
        assert!(gpui_kit::component::Theme::global(cx).mode.is_dark());
        assert_eq!(rust_i18n::t!("nav.dashboard"), "Обзор");
    })
    .unwrap();
    let saved = SettingsFile::load(&folder.path().join("settings.json"));
    assert_eq!(saved.get().theme, ThemeChoice::Dark);
    assert_eq!(saved.get().language, Language::Ru);
}

#[gpui_kit::test]
async fn opened_files_reach_the_screens(cx: &mut TestAppContext) {
    let folder = TempDir::new();
    let window = open(&folder, "", cx).await;
    let file = PathBuf::from("отчёт.txt");
    cx.update(|cx| shell::open_files(vec![file.clone()], cx));
    cx.update_window(window, |_, window, cx| {
        window.render_frame(cx);
        assert_eq!(shell::files(cx).read(cx).last, [file]);
    })
    .unwrap();
}

/// Every language must have every string.
#[test]
fn translations_are_complete() {
    let source = include_str!("../../locales/app.yml");
    let mut key = "";
    let mut found: Vec<(&str, Vec<&str>)> = Vec::new();
    for line in source.lines().filter(|line| !line.is_empty()) {
        if let Some(entry) = line.strip_prefix("  ") {
            found.last_mut().unwrap().1.push(&entry[..2]);
        } else {
            key = line.trim_end_matches(':');
            if !key.starts_with("_version") {
                found.push((key, Vec::new()));
            }
        }
    }
    assert!(!key.is_empty());
    for (key, languages) in found {
        assert_eq!(languages, ["en", "ru"], "{key}");
    }
}
