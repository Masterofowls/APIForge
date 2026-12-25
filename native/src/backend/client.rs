//! Calls to the APIForge backend. They block, so they run only off the UI thread.

use std::fs::{self, File};
use std::io::{self, Read as _};
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use rust_i18n::t;
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;
use ureq::http::{Method, Request, Response};
use ureq::{Agent, Body, SendBody};

const TOKEN_HEADER: &str = "x-apiforge-token";
/// For the work of the backend itself.
const QUICK: Duration = Duration::from_secs(30);
/// For work that waits for other servers: requests may take ten minutes.
const SLOW: Duration = Duration::from_secs(11 * 60);
const MAX_RESPONSE: u64 = 64 * 1024 * 1024;

#[derive(Clone, Debug, PartialEq)]
pub enum ApiError {
    /// The backend is still starting or has stopped.
    NotReady,
    Network(String),
    /// The backend refused; `code` is a key of `errors.*` in the locale file.
    Refused {
        status: u16,
        code: String,
        names: String,
        message: String,
    },
    /// The answer does not match the expected type.
    Format(String),
    /// A file on this computer could not be read or written.
    File(String),
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NotReady => f.write_str(&t!("error.not_ready")),
            Self::Network(reason) => f.write_str(&t!("error.network", reason = reason)),
            Self::Refused {
                code,
                names,
                message,
                ..
            } => f.write_str(&error_text(code, names, message)),
            Self::Format(reason) => f.write_str(&t!("error.format", reason = reason)),
            Self::File(reason) => f.write_str(&t!("error.file", reason = reason)),
        }
    }
}

impl std::error::Error for ApiError {}

impl From<io::Error> for ApiError {
    fn from(error: io::Error) -> Self {
        Self::File(error.to_string())
    }
}

/// The backend answers in English with a stable code; the code is translated.
pub fn error_text(code: &str, names: &str, message: &str) -> String {
    let key = format!("errors.{code}");
    if crate::_rust_i18n_try_translate(&rust_i18n::locale(), &key).is_some() {
        t!(key, names = names, message = message).into_owned()
    } else {
        t!("errors.unknown", message = message).into_owned()
    }
}

#[derive(Clone)]
pub struct Client {
    agent: Agent,
    base: Arc<str>,
    token: Arc<str>,
}

impl Client {
    pub fn new(base: &str, token: &str) -> Self {
        let mut config = Agent::config_builder()
            .http_status_as_error(false)
            .timeout_connect(Some(Duration::from_secs(10)));
        if base.starts_with("http://") {
            // A system proxy cannot reach the server on this computer.
            config = config.proxy(None);
        }
        Self {
            agent: config.build().new_agent(),
            base: base.trim_end_matches('/').into(),
            token: token.into(),
        }
    }

    pub fn base(&self) -> &str {
        &self.base
    }

    pub fn get<T: DeserializeOwned>(&self, path: &str) -> Result<T, ApiError> {
        self.json(Method::GET, path, None::<&()>, QUICK)
    }

    pub fn post<T: DeserializeOwned>(
        &self,
        path: &str,
        body: &impl Serialize,
    ) -> Result<T, ApiError> {
        self.json(Method::POST, path, Some(body), QUICK)
    }

    /// For calls during which the backend itself waits for another server.
    pub fn post_slow<T: DeserializeOwned>(
        &self,
        path: &str,
        body: &impl Serialize,
    ) -> Result<T, ApiError> {
        self.json(Method::POST, path, Some(body), SLOW)
    }

    pub fn put<T: DeserializeOwned>(
        &self,
        path: &str,
        body: &impl Serialize,
    ) -> Result<T, ApiError> {
        self.json(Method::PUT, path, Some(body), QUICK)
    }

    pub fn patch<T: DeserializeOwned>(
        &self,
        path: &str,
        body: &impl Serialize,
    ) -> Result<T, ApiError> {
        self.json(Method::PATCH, path, Some(body), QUICK)
    }

    pub fn delete(&self, path: &str) -> Result<(), ApiError> {
        self.json(Method::DELETE, path, None::<&()>, QUICK)
    }

    fn json<B: Serialize, T: DeserializeOwned>(
        &self,
        method: Method,
        path: &str,
        body: Option<&B>,
        limit: Duration,
    ) -> Result<T, ApiError> {
        let mut request = self.request(method, path);
        let body = match body {
            Some(body) => {
                request = request.header("content-type", "application/json");
                serde_json::to_vec(body).map_err(|error| ApiError::Format(error.to_string()))?
            }
            None => Vec::new(),
        };
        let request = request.body(body).map_err(network)?;
        let request = self
            .agent
            .configure_request(request)
            .timeout_global(Some(limit))
            .build();
        read_json(self.agent.run(request).map_err(network)?)
    }

    /// Sends a file from disk as the only field of a form.
    pub fn upload<T: DeserializeOwned>(&self, path: &str, file: &Path) -> Result<T, ApiError> {
        const BOUNDARY: &str = "apiforge-7f3a9c51d2e84b60";
        let name = file.file_name().unwrap_or_default().to_string_lossy();
        let name = name
            .replace('"', "%22")
            .replace('\r', "%0D")
            .replace('\n', "%0A");
        let content = File::open(file)?;
        let size = content.metadata()?.len();
        let head = format!(
            "--{BOUNDARY}\r\ncontent-disposition: form-data; name=\"file\"; filename=\"{name}\"\r\n\
             content-type: application/octet-stream\r\n\r\n"
        );
        let tail = format!("\r\n--{BOUNDARY}--\r\n");
        let length = head.len() as u64 + size + tail.len() as u64;
        // The file may grow while it is being sent.
        let mut body = head
            .as_bytes()
            .chain(content.take(size))
            .chain(tail.as_bytes());
        let request = self
            .request(Method::POST, path)
            .header(
                "content-type",
                format!("multipart/form-data; boundary={BOUNDARY}"),
            )
            .header("content-length", length)
            .body(SendBody::from_reader(&mut body))
            .map_err(network)?;
        let request = self
            .agent
            .configure_request(request)
            .timeout_global(Some(SLOW))
            .build();
        read_json(self.agent.run(request).map_err(network)?)
    }

    /// Writes the answer to `target`, which appears only when it is complete.
    pub fn download(&self, path: &str, target: &Path) -> Result<(), ApiError> {
        let request = self.request(Method::GET, path).body(()).map_err(network)?;
        let mut response = self.agent.run(request).map_err(network)?;
        if !response.status().is_success() {
            return read_json(response);
        }
        let mut name = target.file_name().unwrap_or_default().to_os_string();
        name.push(".part");
        let part = target.with_file_name(name);
        let written = File::create(&part)
            .and_then(|mut file| io::copy(&mut response.body_mut().as_reader(), &mut file))
            .and_then(|_| fs::rename(&part, target));
        if written.is_err() {
            let _ = fs::remove_file(&part);
        }
        Ok(written?)
    }

    pub fn healthy(&self, path: &str) -> bool {
        let Ok(request) = self.request(Method::GET, path).body(()) else {
            return false;
        };
        let request = self
            .agent
            .configure_request(request)
            .timeout_global(Some(Duration::from_secs(5)))
            .build();
        self.agent
            .run(request)
            .is_ok_and(|response| response.status().is_success())
    }

    fn request(&self, method: Method, path: &str) -> ureq::http::request::Builder {
        Request::builder()
            .method(method)
            .uri(format!("{}{path}", self.base))
            .header(TOKEN_HEADER, &*self.token)
    }
}

/// For a value inside a query string.
pub fn query(value: &str) -> String {
    url::form_urlencoded::byte_serialize(value.as_bytes()).collect()
}

fn network(error: impl std::fmt::Display) -> ApiError {
    ApiError::Network(error.to_string())
}

fn read_json<T: DeserializeOwned>(mut response: Response<Body>) -> Result<T, ApiError> {
    let bytes = response
        .body_mut()
        .with_config()
        .limit(MAX_RESPONSE)
        .read_to_vec()
        .map_err(network)?;
    if !response.status().is_success() {
        return Err(refusal(response.status().as_u16(), &bytes));
    }
    // `204 No Content` fits `()` and `Option`.
    let json: &[u8] = if bytes.is_empty() { b"null" } else { &bytes };
    serde_json::from_slice(json).map_err(|error| ApiError::Format(error.to_string()))
}

/// `{"error": {"code", "message", "details": {"names": …}}}`
fn refusal(status: u16, body: &[u8]) -> ApiError {
    let body: Value = serde_json::from_slice(body).unwrap_or_default();
    let text = |path: &str| {
        body.pointer(path)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string()
    };
    let names = match body.pointer("/error/details/names") {
        Some(Value::Array(names)) => {
            let names: Vec<_> = names.iter().filter_map(Value::as_str).collect();
            names.join(", ")
        }
        Some(Value::String(names)) => names.clone(),
        _ => String::new(),
    };
    let mut message = text("/error/message");
    if message.is_empty() {
        message = format!("HTTP {status}");
    }
    ApiError::Refused {
        status,
        code: text("/error/code"),
        names,
        message,
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::testing::{Server, TempDir};

    #[test]
    fn sends_the_token_and_json_and_reads_json() {
        let server = Server::answer("200 OK", r#"{"id": 7}"#);
        let client = Client::new(&server.url(), "secret");
        let answer: Value = client
            .post("/api/projects", &json!({"name": "Привет"}))
            .unwrap();
        assert_eq!(answer, json!({"id": 7}));

        let request = server.request();
        assert!(
            request.starts_with("POST /api/projects HTTP/1.1"),
            "{request}"
        );
        assert!(request.to_lowercase().contains("x-apiforge-token: secret"));
        assert!(request.ends_with(r#"{"name":"Привет"}"#), "{request}");
    }

    #[test]
    fn an_empty_answer_fits_the_unit_type() {
        let server = Server::answer("204 No Content", "");
        Client::new(&server.url(), "t")
            .delete("/api/runs/1")
            .unwrap();
    }

    #[test]
    fn a_refusal_is_translated_by_its_code() {
        let server = Server::answer(
            "422 Unprocessable Content",
            r#"{"error": {"code": "unknown_variables", "message": "m", "details": {"names": ["a", "b"]}}}"#,
        );
        let error = Client::new(&server.url(), "t")
            .get::<Value>("/")
            .unwrap_err();
        assert!(matches!(error, ApiError::Refused { status: 422, .. }));
        let ApiError::Refused { code, names, .. } = error else {
            unreachable!()
        };
        assert_eq!(
            (code.as_str(), names.as_str()),
            ("unknown_variables", "a, b")
        );
        assert!(error_text(&code, &names, "m").contains("a, b"));
        assert!(error_text("no_such_code", "", "the reason").contains("the reason"));
    }

    #[test]
    fn another_type_and_a_closed_port_are_different_errors() {
        let server = Server::answer("200 OK", r#"{"id": "text"}"#);
        let error = Client::new(&server.url(), "t")
            .get::<Vec<u32>>("/")
            .unwrap_err();
        assert!(matches!(error, ApiError::Format(_)));

        let error = Client::new("http://127.0.0.1:1", "t")
            .get::<()>("/")
            .unwrap_err();
        assert!(matches!(error, ApiError::Network(_)));
    }

    #[test]
    fn a_file_is_sent_as_a_form_with_its_name() {
        let folder = TempDir::new();
        let file = folder.path().join("отчёт.txt");
        fs::write(&file, "content").unwrap();
        let server = Server::answer("201 Created", r#"{"id": "1"}"#);
        let _: Value = Client::new(&server.url(), "t")
            .upload("/api/files", &file)
            .unwrap();
        let request = server.request();
        assert!(request.contains("name=\"file\"; filename=\"отчёт.txt\""));
        assert!(request.contains("\r\n\r\ncontent\r\n--apiforge-"));
        assert!(request.ends_with("--\r\n"), "the length must cover the end");
    }

    #[test]
    fn a_download_replaces_the_target_only_when_complete() {
        let folder = TempDir::new();
        let target = folder.path().join("a.apiforge");
        fs::write(&target, "old").unwrap();
        let server = Server::answer("500 Internal Server Error", "");
        let client = Client::new(&server.url(), "t");
        assert!(client.download("/api/backup", &target).is_err());
        assert_eq!(fs::read_to_string(&target).unwrap(), "old");

        let server = Server::answer("200 OK", "new");
        Client::new(&server.url(), "t")
            .download("/api/backup", &target)
            .unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), "new");
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 1);
    }

    #[test]
    fn a_query_value_cannot_add_parameters() {
        assert_eq!(query("a b&limit=1"), "a+b%26limit%3D1");
    }
}
