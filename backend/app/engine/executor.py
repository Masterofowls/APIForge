import base64
import json
import re
import time
from collections.abc import Callable
from contextlib import ExitStack
from dataclasses import dataclass, field
from http.cookiejar import CookieJar
from pathlib import Path
from typing import IO, Any
from urllib.parse import quote, urlencode

import grpc
import httpx

from app.core.errors import AppError
from app.engine import grpc_client
from app.engine.assertions import AssertionResult, evaluate, extract
from app.engine.network import NetworkSettings, client_options, is_local
from app.engine.oauth import TokenCache
from app.engine.scripts import ScriptError, ScriptResult, run_script
from app.engine.spec import Assertion, RequestSpec
from app.engine.variables import Variables

MAX_BODY_BYTES = 5 * 1024 * 1024
USER_AGENT = "APIForge/0.1"
_PATH_PARAM = re.compile(r"(?<=/):([A-Za-z_][\w.-]*)(?=[/?#]|$)")
_SCHEME = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.-]*://")


@dataclass(frozen=True)
class LocalFile:
    path: Path
    name: str
    content_type: str


FileLookup = Callable[[str], LocalFile]


@dataclass
class ExecutionResult:
    method: str
    url: str
    status_code: int = 0
    reason: str = ""
    headers: list[tuple[str, str]] = field(default_factory=list)
    body: str = ""
    body_encoding: str = "text"
    truncated: str | None = None
    size: int = 0
    duration_ms: float = 0
    error: dict[str, str] | None = None
    assertions: list[AssertionResult] = field(default_factory=list)
    history_id: str | None = None
    console: list[str] = field(default_factory=list)
    captured: list[str] = field(default_factory=list)
    # Set by protocols whose status codes say nothing about success the HTTP way.
    ok: bool | None = None

    @property
    def passed(self) -> bool:
        if self.error:
            return False
        if self.assertions:
            return all(item.passed for item in self.assertions)
        return self.status_code < 400 if self.ok is None else self.ok


@dataclass
class PreparedRequest:
    method: str
    url: str
    headers: list[tuple[str, str]]
    content: bytes | None = None
    file: LocalFile | None = None
    parts: list[tuple[str, str | LocalFile]] | None = None

    def set_header(self, name: str, value: str) -> None:
        self.headers = [item for item in self.headers if item[0].lower() != name.lower()]
        self.headers.append((name, value))

    def default_header(self, name: str, value: str) -> None:
        if all(key.lower() != name.lower() for key, _ in self.headers):
            self.headers.append((name, value))


def _append_query(url: str, pairs: list[tuple[str, str]]) -> str:
    url, _, _ = url.partition("#")
    if not pairs:
        return url
    separator = "" if url.endswith(("?", "&")) else "&" if "?" in url else "?"
    return f"{url}{separator}{urlencode(pairs, quote_via=quote)}"


def _fill_path(url: str, values: dict[str, str]) -> str:
    def replace(match: re.Match[str]) -> str:
        value = values.get(match.group(1))
        return quote(value, safe="") if value else match.group(0)

    path, separator, rest = url.partition("?")
    return _PATH_PARAM.sub(replace, path) + separator + rest


def _graphql_payload(query: str, variables: str, strict: bool, operation: str = "") -> bytes:
    variables = variables.strip() or "{}"
    try:
        valid = isinstance(json.loads(variables), dict)
    except ValueError:
        valid = False
    if strict and not valid:
        raise AppError(422, "invalid_graphql_variables", "GraphQL variables must be a JSON object")
    # Inserted as text, so that long numbers keep every digit.
    name = f', "operationName": {json.dumps(operation)}' if operation else ""
    text = json.dumps(query, ensure_ascii=False)
    return f'{{"query": {text}, "variables": {variables}{name}}}'.encode()


_TEXT_TYPES = {
    "json": "application/json",
    "xml": "application/xml",
    "yaml": "application/yaml",
    "text": "text/plain; charset=utf-8",
}


def prepare(
    spec: RequestSpec, variables: Variables, find_file: FileLookup, *, strict: bool = True
) -> PreparedRequest:
    """Without `strict` unknown variables stay in the text, which is what a preview needs."""
    resolve = variables.resolve

    def pairs(items: list[Any]) -> list[tuple[str, str]]:
        return [
            (resolve(item.key), resolve(item.value))
            for item in items
            if item.enabled and item.key.strip()
        ]

    url = _fill_path(resolve(spec.url).strip(), dict(pairs(spec.path_params)))
    query = pairs(spec.params)
    prepared = PreparedRequest(spec.method, url, pairs(spec.headers))
    auth, body = spec.auth, spec.body

    match auth.type:
        case "oauth2" if auth.token.strip():
            prepared.set_header("Authorization", f"Bearer {resolve(auth.token).strip()}".strip())
        case "bearer":
            # An empty token would leave a trailing space, which HTTP does not allow. The server
            # answers such a request itself, usually with 401.
            prepared.set_header("Authorization", f"Bearer {resolve(auth.token).strip()}".strip())
        case "basic":
            credentials = f"{resolve(auth.username)}:{resolve(auth.password)}"
            encoded = base64.b64encode(credentials.encode()).decode()
            variables.hide_derived(credentials, encoded)
            prepared.set_header("Authorization", f"Basic {encoded}")
        case "api_key" if auth.key.strip():
            key, value = resolve(auth.key), resolve(auth.value)
            if auth.placement == "query":
                query.append((key, value))
            else:
                prepared.set_header(key, value)

    match body.mode:
        case "json" | "xml" | "yaml" | "text":
            prepared.content = resolve(body.text).encode()
            prepared.default_header("Content-Type", _TEXT_TYPES[body.mode])
        case "graphql":
            query_text, query_variables = resolve(body.text), resolve(body.variables)
            if strict:
                variables.raise_for_problems()
            prepared.content = _graphql_payload(query_text, query_variables, strict, body.operation)
            prepared.default_header("Content-Type", "application/json")
        case "form":
            prepared.content = urlencode(pairs(body.fields)).encode()
            prepared.default_header("Content-Type", "application/x-www-form-urlencoded")
        case "multipart":
            prepared.parts = [
                (
                    resolve(item.key),
                    find_file(item.file_id or "") if item.type == "file" else resolve(item.value),
                )
                for item in body.fields
                if item.enabled and item.key.strip()
            ]
            # HTTPX has to set Content-Type itself, otherwise the boundary is lost.
            prepared.headers = [
                item for item in prepared.headers if item[0].lower() != "content-type"
            ]
        case "file":
            prepared.file = find_file(body.file_id or "")
            prepared.default_header("Content-Type", prepared.file.content_type)

    if strict:
        variables.raise_for_problems()
    if prepared.url and not _SCHEME.match(prepared.url):
        prepared.url = f"http://{prepared.url}"
    prepared.url = _append_query(prepared.url, query)
    return prepared


def _error_code(exc: Exception) -> str:
    match exc:
        case httpx.TimeoutException():
            return "timeout"
        case httpx.ConnectError():
            text = str(exc).lower()
            return "tls_error" if "certificate" in text or "ssl" in text else "connect_failed"
        case httpx.UnsupportedProtocol() | httpx.InvalidURL() | ValueError():
            return "invalid_url"
        case httpx.TooManyRedirects():
            return "too_many_redirects"
        case httpx.LocalProtocolError():
            return "invalid_request"
        case _:
            return "network_error"


def _read_body(response: httpx.Response, deadline: float) -> tuple[bytes, str | None]:
    body = bytearray()
    try:
        for chunk in response.iter_bytes():
            body += chunk
            if len(body) > MAX_BODY_BYTES:
                return bytes(body[:MAX_BODY_BYTES]), "size"
            if time.perf_counter() > deadline:
                return bytes(body), "timeout"
    except httpx.ReadTimeout:
        return bytes(body), "timeout"
    return bytes(body), None


def _decode_body(raw: bytes, response: httpx.Response, truncated: bool) -> tuple[str, str]:
    encoding = response.charset_encoding or "utf-8"
    try:
        return raw.decode(encoding), "text"
    except LookupError, UnicodeDecodeError:
        pass
    # Truncation can cut a multi-byte character in half.
    content_type = response.headers.get("content-type", "")
    if truncated and (content_type.startswith("text/") or "json" in content_type):
        return raw.decode("utf-8", errors="replace"), "text"
    return base64.b64encode(raw).decode(), "base64"


def request_payload(
    prepared: PreparedRequest, stack: ExitStack
) -> tuple[list[tuple[bytes, bytes]], dict[str, Any]]:
    """The headers and the body for httpx. The stack closes the files that are sent."""
    headers = [("User-Agent", USER_AGENT)]
    if any(key.lower() == "user-agent" for key, _ in prepared.headers):
        headers = []
    encoded = [(key.encode(), value.encode()) for key, value in headers + prepared.headers]

    def open_file(file: LocalFile) -> IO[bytes]:
        return stack.enter_context(file.path.open("rb"))

    payload: dict[str, Any] = {}
    if prepared.content is not None:
        payload["content"] = prepared.content
    elif prepared.file:
        payload["content"] = open_file(prepared.file)
        encoded.append((b"Content-Length", str(prepared.file.path.stat().st_size).encode()))
    elif prepared.parts:
        payload["files"] = [
            (name, (part.name, open_file(part), part.content_type))
            if isinstance(part, LocalFile)
            else (name, (None, part.encode()))
            for name, part in prepared.parts
        ]
    return encoded, payload


def _send(
    prepared: PreparedRequest,
    spec: RequestSpec,
    result: ExecutionResult,
    jar: CookieJar | None,
    network: NetworkSettings,
) -> None:
    timeout = spec.options.timeout_ms / 1000
    with ExitStack() as stack:
        encoded, payload = request_payload(prepared, stack)
        client = stack.enter_context(
            httpx.Client(
                timeout=timeout,
                follow_redirects=spec.options.follow_redirects,
                cookies=jar,
                **client_options(network, prepared.url, spec.options.verify_tls),
            )
        )
        started = time.perf_counter()
        try:
            with client.stream(prepared.method, prepared.url, headers=encoded, **payload) as resp:
                raw, result.truncated = _read_body(resp, started + timeout)
                result.duration_ms = round((time.perf_counter() - started) * 1000, 1)
                result.url = str(resp.url)
                result.status_code = resp.status_code
                result.reason = resp.reason_phrase
                result.headers = list(resp.headers.multi_items())
                result.size = len(raw)
                result.body, result.body_encoding = _decode_body(raw, resp, bool(result.truncated))
        finally:
            if not result.duration_ms:
                result.duration_ms = round((time.perf_counter() - started) * 1000, 1)


def _script(
    text: str,
    spec: RequestSpec,
    variables: Variables,
    data: dict[str, str],
    response: ExecutionResult | None = None,
) -> ScriptResult:
    payload: dict[str, Any] = {
        "variables": variables.snapshot(),
        "data": data,
        "request": {"method": spec.method, "url": spec.url},
        "response": None
        if response is None
        else {
            "status": response.status_code,
            "reason": response.reason,
            "duration": response.duration_ms,
            "headers": response.headers,
            "body": response.body if response.body_encoding == "text" else "",
        },
    }
    outcome = run_script(text, payload)
    for name, value in outcome.variables.items():
        variables.set(name, value)
    for name in outcome.unset:
        variables.unset(name)
    return outcome


def _test_results(outcome: ScriptResult, variables: Variables) -> list[AssertionResult]:
    return [
        AssertionResult(
            type="script",
            target=variables.mask(item["name"]),
            operator="passes",
            expected="",
            actual=None,
            passed=item["passed"],
            problem=None if item["passed"] else variables.mask(item["message"]),
        )
        for item in outcome.tests
    ]


def _capture(spec: RequestSpec, variables: Variables, result: ExecutionResult) -> None:
    for item in spec.captures:
        name = item.variable.strip()
        if not item.enabled or not name:
            continue
        value = extract(item.source, variables.resolve(item.path), result)
        if value is None:
            result.assertions.append(
                AssertionResult(
                    type="capture",
                    target=name,
                    operator="exists",
                    expected="",
                    actual=None,
                    passed=False,
                    problem="value_not_found",
                )
            )
            continue
        variables.set(name, value)
        result.captured.append(name)


def _call_grpc(
    spec: RequestSpec,
    prepared: PreparedRequest,
    result: ExecutionResult,
    variables: Variables,
    find_file: FileLookup,
    network: NetworkSettings,
) -> None:
    """A unary call, or the replies of a server stream collected into a list."""
    timeout = spec.options.timeout_ms / 1000
    protos = {
        item.name: item.path.read_bytes()
        for item in (find_file(proto.file_id) for proto in spec.grpc.protos)
    }
    metadata = [
        (key.lower(), value) for key, value in prepared.headers if key.lower() != "content-type"
    ]
    url = variables.resolve(spec.url).strip()
    message_text = variables.resolve(spec.body.text)
    variables.raise_for_problems()
    with grpc_client.open_channel(url, network) as channel:
        catalog = grpc_client.load_catalog(channel, protos, timeout)
        method = catalog.method(spec.grpc.method)
        if method.client_streaming:
            raise AppError(422, "stream_only", "This method is called over an open connection")
        call = grpc_client.callable_of(channel, method)
        message = grpc_client.encode(method, message_text)
        result.method, result.url = "GRPC", f"{url}/{spec.grpc.method}"
        started = time.perf_counter()
        status, details, replies, response = None, "", [], None
        try:
            if method.server_streaming:
                response = call(message, metadata=metadata, timeout=timeout)
                size = 0
                for item in response:
                    replies.append(grpc_client.decode(item))
                    size += len(replies[-1])
                    if size > MAX_BODY_BYTES:
                        result.truncated = "size"
                        response.cancel()
                        break
                body = "[" + ",\n".join(replies) + "]"
            else:
                reply, response = call.with_call(message, metadata=metadata, timeout=timeout)
                body = grpc_client.decode(reply)
            status = grpc.StatusCode.OK
        except grpc.RpcError as exc:
            status, details, response = exc.code(), exc.details() or "", exc
            body = "[" + ",\n".join(replies) + "]" if replies else ""
        result.duration_ms = round((time.perf_counter() - started) * 1000, 1)
        if status == grpc.StatusCode.UNAVAILABLE:
            result.error = {"code": "connect_failed", "message": variables.mask(details)}
            return
        result.status_code = status.value[0]
        result.reason = status.name if not details else f"{status.name}: {details}"
        result.ok = status == grpc.StatusCode.OK
        for part in (response.initial_metadata(), response.trailing_metadata()):
            result.headers.extend((key, str(value)) for key, value in part or ())
        result.body = body
        result.size = len(body.encode())


def execute(
    spec: RequestSpec,
    variables: Variables,
    find_file: FileLookup,
    *,
    data: dict[str, str] | None = None,
    jar: CookieJar | None = None,
    network: NetworkSettings | None = None,
    tokens: TokenCache | None = None,
    offline: bool = False,
) -> ExecutionResult:
    """Raises AppError when the request cannot be built; network failures go to result.error."""
    data = data or {}
    network = network or NetworkSettings()
    before = ScriptResult()
    if spec.scripts.pre.strip():
        try:
            before = _script(spec.scripts.pre, spec, variables, data)
        except ScriptError as exc:
            raise AppError(422, "script_failed", str(exc)) from exc
    assertions = [
        item.model_copy(
            update={
                "target": variables.resolve(item.target),
                "expected": variables.resolve(item.expected),
            }
        )
        for item in spec.assertions
        if item.enabled
    ]
    auth = spec.auth
    if auth.type == "oauth2" and not auth.token.strip() and tokens is not None:
        filled = auth.model_copy(
            update={
                key: variables.resolve(value)
                for key, value in auth.model_dump().items()
                if isinstance(value, str)
            }
        )
        variables.raise_for_problems()
        token = tokens.get(filled, network)
        variables.hide(token)
        spec = spec.model_copy(update={"auth": auth.model_copy(update={"token": token})})
    if spec.protocol == "websocket":
        raise AppError(422, "stream_only", "A WebSocket is opened, not sent")
    if spec.protocol == "grpc":
        # Only headers and authorization are taken from the usual preparation.
        plain = spec.model_copy(update={"url": "grpc://call", "body": type(spec.body)()})
        prepared = prepare(plain, variables, find_file)
    else:
        prepared = prepare(spec, variables, find_file)
    for name, value in before.headers:
        prepared.set_header(name, variables.resolve(value))
    result = ExecutionResult(method=prepared.method, url=prepared.url, console=before.console)
    if offline:
        target = variables.resolve(spec.url).strip() if spec.protocol == "grpc" else prepared.url
        if not is_local(target if "://" in target else f"//{target}"):
            result.error = {"code": "offline", "message": ""}
            return result
    try:
        if spec.protocol == "grpc":
            _call_grpc(spec, prepared, result, variables, find_file, network)
            if result.error:
                return result
        else:
            _send(prepared, spec, result, jar, network)
    except (httpx.HTTPError, httpx.InvalidURL, ValueError) as exc:
        result.error = {"code": _error_code(exc), "message": variables.mask(str(exc))}
        return result
    result.assertions = [_evaluate_masked(item, result, variables) for item in assertions]
    result.assertions += _test_results(before, variables)
    _capture(spec, variables, result)
    if spec.scripts.post.strip():
        try:
            after = _script(spec.scripts.post, spec, variables, data, result)
        except ScriptError as exc:
            result.error = {"code": "script_failed", "message": variables.mask(str(exc))}
        else:
            result.assertions += _test_results(after, variables)
            result.console += after.console
    result.console = [variables.mask(line) for line in result.console]
    return result


def _evaluate_masked(
    assertion: Assertion, result: ExecutionResult, variables: Variables
) -> AssertionResult:
    outcome = evaluate(assertion, result)
    return outcome.model_copy(
        update={
            "target": variables.mask(outcome.target),
            "expected": variables.mask(outcome.expected),
            "actual": None if outcome.actual is None else variables.mask(outcome.actual)[:1000],
        }
    )
