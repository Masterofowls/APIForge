export type KeyValue = { key: string; value: string; enabled: boolean };

export type FormField = KeyValue & {
  type: 'text' | 'file';
  file_id: string | null;
  file_name: string | null;
};

export type BodyMode =
  'none' | 'json' | 'graphql' | 'xml' | 'yaml' | 'text' | 'form' | 'multipart' | 'file';

export type RequestBody = {
  mode: BodyMode;
  text: string;
  /** GraphQL: the operation to run, when the query has several. */
  operation: string;
  /** GraphQL variables as JSON text. */
  variables: string;
  fields: FormField[];
  file_id: string | null;
  file_name: string | null;
};

export type RequestAuth = {
  type: 'inherit' | 'none' | 'bearer' | 'basic' | 'api_key' | 'oauth2';
  token: string;
  username: string;
  password: string;
  key: string;
  value: string;
  placement: 'header' | 'query';
  grant: 'client_credentials' | 'password' | 'authorization_code';
  token_url: string;
  auth_url: string;
  client_id: string;
  client_secret: string;
  scope: string;
  refresh_token: string;
  redirect_port: number;
};

export type AssertionType = 'status' | 'response_time' | 'header' | 'json_path' | 'body_text';
export type AssertionOperator =
  'equals' | 'not_equals' | 'less_than' | 'greater_than' | 'contains' | 'exists' | 'not_exists';

export type Assertion = {
  type: AssertionType;
  target: string;
  operator: AssertionOperator;
  expected: string;
  enabled: boolean;
};

export type Protocol = 'http' | 'websocket' | 'grpc';
export type CaptureSource = 'json_path' | 'header' | 'cookie' | 'status' | 'body';
export type Capture = { variable: string; source: CaptureSource; path: string; enabled: boolean };
export type ProtoFile = { file_id: string; file_name: string };

export type RequestSpec = {
  protocol: Protocol;
  grpc: { method: string; protos: ProtoFile[] };
  method: string;
  url: string;
  path_params: KeyValue[];
  params: KeyValue[];
  headers: KeyValue[];
  body: RequestBody;
  auth: RequestAuth;
  assertions: Assertion[];
  captures: Capture[];
  scripts: { pre: string; post: string };
  options: {
    timeout_ms: number;
    follow_redirects: boolean;
    verify_tls: boolean;
    use_cookies: boolean;
  };
};

export type Project = { id: string; name: string };
export type RequestSummary = {
  id: string;
  collection_id: string;
  name: string;
  method: string;
  folder: string | null;
};
export type CollectionColor =
  'orange' | 'red' | 'green' | 'teal' | 'blue' | 'purple' | 'yellow' | 'pink' | 'gray';
export type CollectionIcon =
  | 'folder'
  | 'cart'
  | 'user'
  | 'lock'
  | 'bolt'
  | 'database'
  | 'cloud'
  | 'star'
  | 'code'
  | 'globe'
  | 'key'
  | 'rocket'
  | 'heart'
  | 'flag'
  | 'mail'
  | 'card'
  | 'chart'
  | 'bug';
export type Collection = {
  id: string;
  project_id: string;
  name: string;
  auth: RequestAuth | null;
  color: CollectionColor | null;
  icon: CollectionIcon | null;
  folders: string[] | null;
  requests: RequestSummary[];
};
export type SavedRequest = RequestSummary & { spec: RequestSpec };

export type EnvironmentVariable = {
  id: string;
  key: string;
  value: string | null;
  has_value: boolean;
  secret: boolean;
  enabled: boolean;
};
export type VariableInput = {
  id?: string;
  key: string;
  value: string | null;
  secret: boolean;
  enabled: boolean;
};
export type Environment = {
  id: string;
  project_id: string;
  name: string;
  variables: EnvironmentVariable[];
};

export type AssertionResult = Omit<Assertion, 'enabled' | 'type' | 'operator'> & {
  type: AssertionType | 'script' | 'capture';
  operator: AssertionOperator | 'passes';
  actual: string | null;
  passed: boolean;
  problem: string | null;
};

export type ExecutionError = { code: string; message: string; names?: string };

export type ExecutionResult = {
  method: string;
  url: string;
  status_code: number;
  reason: string;
  headers: [string, string][];
  body: string;
  body_encoding: 'text' | 'base64';
  truncated: 'size' | 'timeout' | null;
  size: number;
  duration_ms: number;
  error: ExecutionError | null;
  assertions: AssertionResult[];
  console: string[];
  captured: string[];
  history_id: string | null;
};

export type Preview = {
  method: string;
  url: string;
  headers: [string, string][];
  body: string | null;
  file: string | null;
  parts: { name: string; value: string | null; file: string | null }[] | null;
  truncated: boolean;
  missing_variables: string[];
  cyclic_variables: string[];
  has_secrets: boolean;
  code: Record<'curl' | 'powershell' | 'python' | 'javascript', string>;
};

export type HistoryItem = {
  id: string;
  request_name: string;
  source: 'manual' | 'run';
  created_at: string;
  method: string;
  url: string;
  status_code: number | null;
  duration_ms: number;
  size: number;
  error_code: string | null;
};
export type StoredResponse = { headers: [string, string][]; body: string; truncated: boolean };
export type HistoryDetail = HistoryItem & {
  spec: RequestSpec;
  body_omitted: boolean;
  response: StoredResponse | null;
};

export type RunStatus = 'running' | 'passed' | 'failed' | 'cancelled' | 'interrupted';
export type RunSummary = {
  id: string;
  collection_id: string | null;
  collection_name: string;
  environment_name: string | null;
  status: RunStatus;
  started_at: string;
  duration_ms: number;
  total: number;
  passed: number;
  failed: number;
};
export type RunResult = {
  id: string;
  request_name: string;
  method: string;
  url: string;
  status_code: number | null;
  duration_ms: number;
  passed: boolean;
  iteration: number | null;
  error: ExecutionError | null;
  assertions: AssertionResult[];
};
export type RunDetail = RunSummary & { results: RunResult[] };

export type Dashboard = {
  requests: number;
  succeeded: number;
  average_ms: number | null;
  runs: number;
  runs_passed: number;
  days: { date: string; succeeded: number; failed: number; average_ms: number | null }[];
  recent_runs: RunSummary[];
};

export type ImportResult = {
  collection_id: string | null;
  collection_name: string | null;
  requests: number;
  environment_id: string | null;
  environment_name: string | null;
  warnings: { code: string; count: number }[];
};

export type ImportPreview = {
  kind: 'collection' | 'environment';
  name: string;
  requests: { name: string; method: string; url: string }[];
  variables: number;
  warnings: { code: string; count: number }[];
};

export type GitHubAccount = {
  connected: boolean;
  login: string | null;
  name: string | null;
  avatar: string | null;
};
export type GitHubCode = { user_code: string; verification_uri: string; interval: number };
export type GitHubPoll = {
  state: 'pending' | 'connected' | 'expired' | 'denied';
  interval: number;
};
export type Gist = { exists: boolean; url: string | null; updated_at: string | null };
export type Repositories = {
  items: { full_name: string; private: boolean }[];
  next_page: number | null;
};
export type RepositoryFiles = { items: string[]; truncated: boolean };

export type SamplesResult = { collection_id: string; environment_id: string; service: string };

export type Page<T> = { items: T[]; total: number };
export type ApiError = { code: string; message: string; details: Record<string, unknown> };

export type ClientCertificate = {
  host: string;
  cert_file: string;
  key_file: string;
  passphrase: string;
};
export type AssistantProvider = 'openai' | 'anthropic' | 'deepseek' | 'groq';
export type AssistantKey = {
  provider: AssistantProvider;
  model: string;
  key: string;
  protect: boolean;
  password: string;
};
export type AssistantStatus = {
  connected: boolean;
  own: {
    provider: AssistantProvider;
    model: string;
    protected: boolean;
    locked: boolean;
  } | null;
  free: boolean;
  used: number;
  limit: number;
};
export type ChatMessage = { role: 'user' | 'assistant'; content: string };
export type OpenPort = {
  host: string;
  port: number;
  scheme: string | null;
  status: number | null;
  server: string;
};
export type NetworkSettings = {
  proxy_mode: 'system' | 'none' | 'custom';
  proxy_url: string;
  no_proxy: string;
  ca_file: string;
  client_certificates: ClientCertificate[];
};
export type CheckStep = {
  name: 'proxy' | 'dns' | 'tcp' | 'tls';
  ok: boolean;
  detail: string;
  duration_ms: number;
};
export type Cookie = {
  name: string;
  value: string;
  domain: string;
  path: string;
  secure: boolean;
  expires: number | null;
};
export type OAuthToken = {
  access_token: string;
  refresh_token: string;
  expires_in: number | null;
};
export type OAuthLogin = { url: string; redirect_uri: string };
export type OAuthStatus = {
  state: 'none' | 'pending' | 'done' | 'failed';
  error: string;
  token: OAuthToken | null;
};
export type StreamEvent = {
  index: number;
  kind: 'open' | 'sent' | 'received' | 'error' | 'closed';
  text: string;
  time: number;
  /** The name and the identifier of a server-sent event. */
  event?: string;
  id?: string;
};
export type StreamPage = { events: StreamEvent[]; closed: boolean };
export type GrpcMethod = {
  name: string;
  client_streaming: boolean;
  server_streaming: boolean;
  example: string;
};

export type SyncState = { auto: boolean; url: string | null; synced_at: string | null };

export type SyncResult = {
  received: number;
  sent: number;
  conflicts: number;
  url: string;
  synced_at: string;
};
