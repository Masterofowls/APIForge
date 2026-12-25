import base64
import json
import re
import time
from collections.abc import Callable
from contextlib import ExitStack
from dataclasses import dataclass, field
from pathlib import Path
from typing import IO, Any
from urllib.parse import quote, urlencode

import httpx

from app.core.errors import AppError
from app.engine.assertions import AssertionResult, evaluate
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

    @property
    def passed(self) -> bool:
        if self.error:
            return False
        if self.assertions:
            return all(item.passed for item in self.assertions)
        return self.status_code < 400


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


def _graphql_payload(query: str, variables: str, strict: bool) -> bytes:
    variables = variables.strip() or "{}"
    try:
        valid = isinstance(json.loads(variables), dict)
    except ValueError:
        valid = False
    if strict and not valid:
        raise AppError(422, "invalid_graphql_variables", "GraphQL variables must be a JSON object")
    # Inserted as text, so that long numbers keep every digit.
    return (
        f'{{"query": {json.dumps(query, ensure_ascii=False)}, "variables": {variables}}}'.encode()
    )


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
            prepared.content = _graphql_payload(query_text, query_variables, strict)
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


def _send(prepared: PreparedRequest, spec: RequestSpec, result: ExecutionResult) -> None:
    timeout = spec.options.timeout_ms / 1000
    headers = [("User-Agent", USER_AGENT)]
    if any(key.lower() == "user-agent" for key, _ in prepared.headers):
        headers = []
    encoded = [(key.encode(), value.encode()) for key, value in headers + prepared.headers]

    with ExitStack() as stack:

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

        client = stack.enter_context(
            httpx.Client(
                timeout=timeout,
                verify=spec.options.verify_tls,
                follow_redirects=spec.options.follow_redirects,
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


def execute(spec: RequestSpec, variables: Variables, find_file: FileLookup) -> ExecutionResult:
    """Raises AppError when the request cannot be built; network failures go to result.error."""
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
    prepared = prepare(spec, variables, find_file)
    result = ExecutionResult(method=prepared.method, url=prepared.url)
    try:
        _send(prepared, spec, result)
    except (httpx.HTTPError, httpx.InvalidURL, ValueError) as exc:
        result.error = {"code": _error_code(exc), "message": variables.mask(str(exc))}
        return result
    result.assertions = [_evaluate_masked(item, result, variables) for item in assertions]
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
