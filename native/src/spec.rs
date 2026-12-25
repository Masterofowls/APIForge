//! Rules about requests that need no backend.

use std::collections::HashSet;
use std::sync::LazyLock;

use regex::{Captures, Regex};

use crate::api::{Assertion, AuthType, BodyMode, CheckType, Operator, RequestSpec};

pub const METHODS: [&str; 7] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

pub const HEADER_NAMES: [&str; 42] = [
    "Accept",
    "Accept-Charset",
    "Accept-Encoding",
    "Accept-Language",
    "Access-Control-Request-Headers",
    "Access-Control-Request-Method",
    "Authorization",
    "Cache-Control",
    "Connection",
    "Content-Disposition",
    "Content-Encoding",
    "Content-Language",
    "Content-Type",
    "Cookie",
    "Date",
    "ETag",
    "Expect",
    "Forwarded",
    "Host",
    "Idempotency-Key",
    "If-Match",
    "If-Modified-Since",
    "If-None-Match",
    "If-Unmodified-Since",
    "Origin",
    "Pragma",
    "Prefer",
    "Proxy-Authorization",
    "Range",
    "Referer",
    "TE",
    "Traceparent",
    "User-Agent",
    "X-API-Key",
    "X-Correlation-ID",
    "X-CSRF-Token",
    "X-Forwarded-For",
    "X-Forwarded-Host",
    "X-Forwarded-Proto",
    "X-HTTP-Method-Override",
    "X-Request-ID",
    "X-Requested-With",
];

static VARIABLE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\{\{\s*([\p{L}\p{N}_.-]+)\s*\}\}").unwrap());
static VARIABLE_NAME: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[\p{L}\p{N}_.-]+$").unwrap());
static PATH_NAME: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[A-Za-z_][\w.-]*$").unwrap());
static CURL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)^\s*curl(\.exe)?\s").unwrap());
static LINK: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"https?://[^\s"'<>\\]+"#).unwrap());

pub fn new_check() -> Assertion {
    Assertion {
        kind: CheckType::Status,
        target: String::new(),
        operator: Operator::Equals,
        expected: "200".into(),
        enabled: true,
    }
}

pub fn is_variable_name(name: &str) -> bool {
    VARIABLE_NAME.is_match(name)
}

/// Variables of the texts that will be sent and that `known` does not have.
pub fn missing_variables(spec: &RequestSpec, known: &HashSet<&str>) -> Vec<String> {
    let mut missing: Vec<String> = Vec::new();
    for text in sent_texts(spec) {
        for found in VARIABLE.captures_iter(text) {
            let name = &found[1];
            if !known.contains(name) && !missing.iter().any(|item| item == name) {
                missing.push(name.into());
            }
        }
    }
    missing
}

fn sent_texts(spec: &RequestSpec) -> Vec<&str> {
    let mut texts = vec![spec.url.as_str()];
    let rows = [&spec.path_params, &spec.params, &spec.headers];
    for row in rows.into_iter().flatten().filter(|row| row.enabled) {
        texts.extend([row.key.as_str(), &row.value]);
    }
    let body = &spec.body;
    match body.mode {
        BodyMode::Form | BodyMode::Multipart => {
            for row in body.fields.iter().filter(|row| row.enabled) {
                texts.extend([row.key.as_str(), &row.value]);
            }
        }
        BodyMode::Graphql => texts.extend([body.text.as_str(), &body.variables]),
        BodyMode::Json | BodyMode::Xml | BodyMode::Yaml | BodyMode::Text => texts.push(&body.text),
        BodyMode::None | BodyMode::File => {}
    }
    let auth = &spec.auth;
    match auth.kind {
        AuthType::Bearer => texts.push(&auth.token),
        AuthType::Basic => texts.extend([auth.username.as_str(), &auth.password]),
        AuthType::ApiKey => texts.extend([auth.key.as_str(), &auth.value]),
        AuthType::Inherit | AuthType::None => {}
    }
    texts
}

pub fn rename_in_text(text: &str, old: &str, new: &str) -> String {
    VARIABLE
        .replace_all(text, |found: &Captures| {
            if &found[1] == old {
                format!("{{{{{new}}}}}")
            } else {
                found[0].to_string()
            }
        })
        .into_owned()
}

pub fn rename_variable(spec: &mut RequestSpec, old: &str, new: &str) {
    let rename = |text: &mut String| {
        if text.contains("{{") {
            *text = rename_in_text(text, old, new);
        }
    };
    rename(&mut spec.url);
    for rows in [&mut spec.path_params, &mut spec.params, &mut spec.headers] {
        for row in rows {
            rename(&mut row.key);
            rename(&mut row.value);
        }
    }
    rename(&mut spec.body.text);
    rename(&mut spec.body.variables);
    for row in &mut spec.body.fields {
        rename(&mut row.key);
        rename(&mut row.value);
    }
    let auth = &mut spec.auth;
    for text in [
        &mut auth.token,
        &mut auth.username,
        &mut auth.password,
        &mut auth.key,
        &mut auth.value,
    ] {
        rename(text);
    }
    for check in &mut spec.assertions {
        rename(&mut check.target);
        rename(&mut check.expected);
    }
}

/// The `:name` parts of the path.
pub fn path_param_names(url: &str) -> Vec<String> {
    let path = url.split(['?', '#']).next().unwrap_or_default();
    let mut names: Vec<String> = Vec::new();
    for part in path.split('/').skip(1) {
        if let Some(name) = part.strip_prefix(':')
            && PATH_NAME.is_match(name)
            && !names.iter().any(|item| item == name)
        {
            names.push(name.into());
        }
    }
    names
}

pub fn is_curl(text: &str) -> bool {
    CURL.is_match(text)
}

pub fn is_link(text: &str) -> bool {
    LINK.find(text).is_some_and(|found| found.as_str() == text)
}

/// The web address that contains the byte `offset` of `text`.
pub fn link_at(text: &str, offset: usize) -> Option<&str> {
    LINK.find_iter(text)
        .find(|found| found.start() <= offset && offset <= found.end())
        .map(|found| found.as_str())
}

/// "https://x.dev/orders/7?a=1" gives "/orders/7".
pub fn name_from_url(url: &str) -> String {
    let address = url.split_once("://").map_or(url, |(_, rest)| rest);
    let address = address.split(['?', '#']).next().unwrap_or_default();
    let name = match address.find('/') {
        Some(slash) if slash + 1 < address.len() => &address[slash..],
        _ => address,
    };
    name.chars().take(200).collect()
}

/// A link to the same server may get the headers and the authorization.
pub fn same_server(left: &str, right: &str) -> bool {
    match (url::Url::parse(left), url::Url::parse(right)) {
        (Ok(left), Ok(right)) => left.origin().is_tuple() && left.origin() == right.origin(),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::KeyValue;

    fn row(key: &str, value: &str, enabled: bool) -> KeyValue {
        KeyValue {
            key: key.into(),
            value: value.into(),
            enabled,
        }
    }

    #[test]
    fn missing_variables_are_found_only_in_what_is_sent() {
        let mut spec = RequestSpec {
            url: "{{host}}/{{ id }}/{{id}}".into(),
            headers: vec![row("A", "{{on}}", true), row("B", "{{off}}", false)],
            ..RequestSpec::default()
        };
        spec.body.text = "{{unsent}}".into();
        spec.auth.token = "{{unused}}".into();
        assert_eq!(
            missing_variables(&spec, &HashSet::from(["host"])),
            ["id", "on"]
        );
        spec.body.mode = BodyMode::Json;
        spec.auth.kind = AuthType::Bearer;
        assert_eq!(
            missing_variables(&spec, &HashSet::from(["host", "id", "on"])),
            ["unsent", "unused"]
        );
    }

    #[test]
    fn a_variable_is_renamed_everywhere() {
        let mut spec = RequestSpec {
            url: "{{a}}/{{ab}}".into(),
            params: vec![row("{{ a }}", "x{{a}}", true)],
            ..RequestSpec::default()
        };
        rename_variable(&mut spec, "a", "b");
        assert_eq!(spec.url, "{{b}}/{{ab}}");
        assert_eq!(spec.params, [row("{{b}}", "x{{b}}", true)]);
    }

    #[test]
    fn path_names_are_not_ports_or_queries() {
        assert_eq!(
            path_param_names("https://x.dev:8080/users/:id/:id/posts/:post_id?a=/:no"),
            ["id", "post_id"]
        );
        assert!(path_param_names("http://localhost:3000/a:b").is_empty());
    }

    #[test]
    fn names_curl_and_links() {
        assert_eq!(name_from_url("https://x.dev/orders/7?a=1"), "/orders/7");
        assert_eq!(name_from_url("https://x.dev/"), "x.dev/");
        assert!(is_curl("  curl.exe -X POST http://x"));
        assert!(!is_curl("curly"));
        assert!(is_link("https://x.dev/openapi.json"));
        assert!(!is_link("see https://x.dev"));
        let text = r#"{"next": "https://x.dev/a?b=1"}"#;
        assert_eq!(link_at(text, 15), Some("https://x.dev/a?b=1"));
        assert_eq!(link_at(text, 3), None);
    }

    #[test]
    fn only_the_same_origin_is_the_same_server() {
        assert!(same_server("https://x.dev/a", "https://x.dev:443/b"));
        assert!(!same_server("https://x.dev/a", "http://x.dev/a"));
        assert!(!same_server("https://x.dev.evil.com/", "https://x.dev/"));
        assert!(!same_server("", ""));
    }
}
