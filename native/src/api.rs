//! The types of the backend API. They mirror `frontend/src/shared/api/types.ts`.

use serde::{Deserialize, Serialize};

/// Declares an enum with a fixed set of values that the user can choose from.
macro_rules! choices {
    ($(#[$meta:meta])* $name:ident { $($variant:ident = $key:literal),+ $(,)? }) => {
        $(#[$meta])*
        #[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, PartialEq, Serialize)]
        pub enum $name {
            $(#[serde(rename = $key)] $variant),+
        }

        impl $name {
            pub const ALL: &[Self] = &[$(Self::$variant),+];

            /// The value in the API and the end of the key in the locale file.
            pub fn key(self) -> &'static str {
                match self {
                    $(Self::$variant => $key),+
                }
            }
        }
    };
}

fn yes() -> bool {
    true
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct KeyValue {
    pub key: String,
    pub value: String,
    #[serde(default = "yes")]
    pub enabled: bool,
}

choices!(FieldType { Text = "text", File = "file" });

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct FormField {
    pub key: String,
    #[serde(default)]
    pub value: String,
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(rename = "type", default = "FormField::text")]
    pub kind: FieldType,
    #[serde(default)]
    pub file_id: Option<String>,
    #[serde(default)]
    pub file_name: Option<String>,
}

impl FormField {
    fn text() -> FieldType {
        FieldType::Text
    }
}

choices!(BodyMode {
    None = "none",
    Json = "json",
    Graphql = "graphql",
    Xml = "xml",
    Yaml = "yaml",
    Text = "text",
    Form = "form",
    Multipart = "multipart",
    File = "file",
});

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default)]
pub struct RequestBody {
    pub mode: BodyMode,
    pub text: String,
    /// GraphQL variables as JSON text.
    pub variables: String,
    pub fields: Vec<FormField>,
    pub file_id: Option<String>,
    pub file_name: Option<String>,
}

impl Default for RequestBody {
    fn default() -> Self {
        Self {
            mode: BodyMode::None,
            text: String::new(),
            variables: String::new(),
            fields: Vec::new(),
            file_id: None,
            file_name: None,
        }
    }
}

choices!(AuthType {
    Inherit = "inherit",
    None = "none",
    Bearer = "bearer",
    Basic = "basic",
    ApiKey = "api_key",
});

choices!(Placement { Header = "header", Query = "query" });

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct RequestAuth {
    #[serde(rename = "type")]
    pub kind: AuthType,
    #[serde(default)]
    pub token: String,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub key: String,
    #[serde(default)]
    pub value: String,
    #[serde(default = "RequestAuth::header")]
    pub placement: Placement,
}

impl RequestAuth {
    fn header() -> Placement {
        Placement::Header
    }

    pub fn empty(kind: AuthType) -> Self {
        Self {
            kind,
            token: String::new(),
            username: String::new(),
            password: String::new(),
            key: String::new(),
            value: String::new(),
            placement: Placement::Header,
        }
    }
}

choices!(CheckType {
    Status = "status",
    ResponseTime = "response_time",
    Header = "header",
    JsonPath = "json_path",
    BodyText = "body_text",
});

choices!(Operator {
    Equals = "equals",
    NotEquals = "not_equals",
    LessThan = "less_than",
    GreaterThan = "greater_than",
    Contains = "contains",
    Exists = "exists",
    NotExists = "not_exists",
});

impl CheckType {
    pub fn operators(self) -> &'static [Operator] {
        use Operator::{Contains, Equals, Exists, GreaterThan, LessThan, NotEquals, NotExists};
        match self {
            Self::Status => &[Equals, NotEquals, LessThan, GreaterThan],
            Self::ResponseTime => &[LessThan, GreaterThan],
            Self::Header => &[Equals, NotEquals, Contains, Exists, NotExists],
            Self::JsonPath => Operator::ALL,
            Self::BodyText => &[Contains, Equals, NotEquals, Exists, NotExists],
        }
    }

    pub fn has_target(self) -> bool {
        matches!(self, Self::Header | Self::JsonPath)
    }
}

impl Operator {
    pub fn has_expected(self) -> bool {
        !matches!(self, Self::Exists | Self::NotExists)
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Assertion {
    #[serde(rename = "type")]
    pub kind: CheckType,
    #[serde(default)]
    pub target: String,
    pub operator: Operator,
    #[serde(default)]
    pub expected: String,
    #[serde(default = "yes")]
    pub enabled: bool,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default)]
pub struct RequestOptions {
    pub timeout_ms: u32,
    pub follow_redirects: bool,
    pub verify_tls: bool,
}

impl Default for RequestOptions {
    fn default() -> Self {
        Self {
            timeout_ms: 30_000,
            follow_redirects: true,
            verify_tls: true,
        }
    }
}

/// Missing fields get their defaults: a draft may come from an older version.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default)]
pub struct RequestSpec {
    pub method: String,
    pub url: String,
    pub path_params: Vec<KeyValue>,
    pub params: Vec<KeyValue>,
    pub headers: Vec<KeyValue>,
    pub body: RequestBody,
    pub auth: RequestAuth,
    pub assertions: Vec<Assertion>,
    pub options: RequestOptions,
}

impl Default for RequestSpec {
    fn default() -> Self {
        Self {
            method: "GET".into(),
            url: String::new(),
            path_params: Vec::new(),
            params: Vec::new(),
            headers: Vec::new(),
            body: RequestBody::default(),
            auth: RequestAuth::empty(AuthType::Inherit),
            assertions: Vec::new(),
            options: RequestOptions::default(),
        }
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Project {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct RequestSummary {
    pub id: String,
    pub collection_id: String,
    pub name: String,
    pub method: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct SavedRequest {
    pub id: String,
    pub collection_id: String,
    pub name: String,
    pub spec: RequestSpec,
}

choices!(CollectionColor {
    Orange = "orange",
    Red = "red",
    Green = "green",
    Teal = "teal",
    Blue = "blue",
    Purple = "purple",
});

choices!(CollectionIcon {
    Folder = "folder",
    Cart = "cart",
    User = "user",
    Lock = "lock",
    Bolt = "bolt",
    Database = "database",
    Cloud = "cloud",
    Star = "star",
});

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Collection {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub auth: Option<RequestAuth>,
    #[serde(default)]
    pub color: Option<CollectionColor>,
    #[serde(default)]
    pub icon: Option<CollectionIcon>,
    #[serde(default)]
    pub requests: Vec<RequestSummary>,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Variable {
    pub id: String,
    pub key: String,
    pub value: Option<String>,
    #[serde(default)]
    pub has_value: bool,
    pub secret: bool,
    pub enabled: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct VariableInput {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub key: String,
    /// `None` keeps the saved secret.
    pub value: Option<String>,
    pub secret: bool,
    pub enabled: bool,
}

impl From<&Variable> for VariableInput {
    fn from(saved: &Variable) -> Self {
        Self {
            id: Some(saved.id.clone()),
            key: saved.key.clone(),
            value: saved.value.clone(),
            secret: saved.secret,
            enabled: saved.enabled,
        }
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Environment {
    pub id: String,
    pub name: String,
    pub variables: Vec<Variable>,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct CheckResult {
    #[serde(rename = "type")]
    pub kind: CheckType,
    #[serde(default)]
    pub target: String,
    pub operator: Operator,
    #[serde(default)]
    pub expected: String,
    pub actual: Option<String>,
    pub passed: bool,
    pub problem: Option<String>,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct ExecutionError {
    pub code: String,
    pub message: String,
    #[serde(default)]
    pub names: String,
}

impl std::fmt::Display for ExecutionError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&crate::backend::error_text(
            &self.code,
            &self.names,
            &self.message,
        ))
    }
}

choices!(BodyEncoding { Text = "text", Base64 = "base64" });
choices!(Truncated { Size = "size", Timeout = "timeout" });

#[derive(Clone, Debug, Deserialize)]
pub struct ExecutionResult {
    pub url: String,
    pub status_code: u16,
    pub reason: String,
    pub headers: Vec<(String, String)>,
    pub body: String,
    pub body_encoding: BodyEncoding,
    pub truncated: Option<Truncated>,
    pub size: u64,
    pub duration_ms: f64,
    pub error: Option<ExecutionError>,
    #[serde(default)]
    pub assertions: Vec<CheckResult>,
    pub history_id: Option<String>,
}

impl ExecutionResult {
    pub fn content_type(&self) -> &str {
        self.headers
            .iter()
            .find(|(name, _)| name.eq_ignore_ascii_case("content-type"))
            .and_then(|(_, value)| value.split(';').next())
            .unwrap_or_default()
            .trim()
    }
}

#[derive(Clone, Debug, Deserialize)]
pub struct PreviewPart {
    pub name: String,
    pub value: Option<String>,
    pub file: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct PreviewCode {
    pub curl: String,
    pub powershell: String,
    pub python: String,
    pub javascript: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Preview {
    pub method: String,
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub body: Option<String>,
    pub file: Option<String>,
    pub parts: Option<Vec<PreviewPart>>,
    pub truncated: bool,
    pub missing_variables: Vec<String>,
    pub cyclic_variables: Vec<String>,
    pub has_secrets: bool,
    pub code: PreviewCode,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct HistoryItem {
    pub id: String,
    pub request_name: String,
    pub source: String,
    pub created_at: String,
    pub method: String,
    pub url: String,
    pub status_code: Option<u16>,
    pub duration_ms: f64,
    pub size: u64,
}

#[derive(Clone, Debug, Deserialize)]
pub struct StoredResponse {
    pub headers: Vec<(String, String)>,
    pub body: String,
    pub truncated: bool,
}

#[derive(Clone, Debug, Deserialize)]
pub struct HistoryDetail {
    #[serde(flatten)]
    pub item: HistoryItem,
    pub spec: RequestSpec,
    pub body_omitted: bool,
    pub response: Option<StoredResponse>,
}

choices!(RunStatus {
    Running = "running",
    Passed = "passed",
    Failed = "failed",
    Cancelled = "cancelled",
    Interrupted = "interrupted",
});

#[derive(Clone, Debug, Deserialize)]
pub struct RunSummary {
    pub id: String,
    pub collection_name: String,
    pub environment_name: Option<String>,
    pub status: RunStatus,
    pub started_at: String,
    pub duration_ms: f64,
    pub total: u32,
    pub passed: u32,
}

#[derive(Clone, Debug, Deserialize)]
pub struct RunResult {
    pub id: String,
    pub request_name: String,
    pub method: String,
    pub url: String,
    pub status_code: Option<u16>,
    pub duration_ms: f64,
    pub passed: bool,
    pub error: Option<ExecutionError>,
    #[serde(default)]
    pub assertions: Vec<CheckResult>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct RunDetail {
    #[serde(flatten)]
    pub summary: RunSummary,
    pub results: Vec<RunResult>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Day {
    pub date: String,
    pub succeeded: u32,
    pub failed: u32,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Dashboard {
    pub requests: u32,
    pub succeeded: u32,
    pub average_ms: Option<f64>,
    pub runs: u32,
    pub runs_passed: u32,
    pub days: Vec<Day>,
    pub recent_runs: Vec<RunSummary>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Warning {
    pub code: String,
    pub count: u32,
}

#[derive(Clone, Debug, Deserialize)]
pub struct ImportResult {
    pub collection_name: Option<String>,
    pub requests: u32,
    pub environment_id: Option<String>,
    pub environment_name: Option<String>,
    pub warnings: Vec<Warning>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct SamplesResult {
    pub collection_id: String,
    pub environment_id: String,
    pub service: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct CurlResult {
    pub spec: RequestSpec,
    #[serde(default)]
    pub files_skipped: u32,
}

#[derive(Clone, Debug, Deserialize)]
pub struct StoredFile {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Page<T> {
    pub items: Vec<T>,
    pub total: usize,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Filtered {
    pub result: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_old_draft_gets_the_missing_fields() {
        let spec: RequestSpec =
            serde_json::from_str(r#"{"method": "POST", "url": "u", "body": {"mode": "json"}}"#)
                .unwrap();
        assert_eq!(spec.body.mode, BodyMode::Json);
        assert_eq!(spec.auth.kind, AuthType::Inherit);
        assert_eq!(spec.options.timeout_ms, 30_000);
    }

    #[test]
    fn a_kept_secret_is_sent_as_null() {
        let input = VariableInput {
            id: None,
            key: "token".into(),
            value: None,
            secret: true,
            enabled: true,
        };
        assert_eq!(
            serde_json::to_value(input).unwrap(),
            serde_json::json!({"key": "token", "value": null, "secret": true, "enabled": true})
        );
    }
}
