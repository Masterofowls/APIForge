"""Postman collections (v2.0, v2.1) and environments <-> APIForge."""

import json
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass, field
from typing import Any

from pydantic import ValidationError

from app.core.errors import AppError
from app.engine.spec import Auth, RequestSpec

SCHEMA = "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
MAX_DEPTH = 30


@dataclass
class ImportedEnvironment:
    name: str
    variables: list[dict[str, Any]]


@dataclass
class ImportedCollection:
    name: str
    auth: dict[str, Any] | None = None
    requests: list[tuple[str, RequestSpec]] = field(default_factory=list)
    variables: list[dict[str, Any]] = field(default_factory=list)
    warnings: Counter[str] = field(default_factory=Counter)
    folders: list[str] = field(default_factory=list)
    # Index of a request to the folder it lies in.
    folder_of: dict[int, str] = field(default_factory=dict)


def _text(value: Any) -> str:
    if value is None:
        return ""
    return value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)


def _dicts(value: Any) -> Iterator[dict[str, Any]]:
    return (
        (item for item in value if isinstance(item, dict)) if isinstance(value, list) else iter(())
    )


def _pairs(value: Any) -> list[dict[str, Any]]:
    return [
        {
            "key": _text(item.get("key")),
            "value": _text(item.get("value")),
            "enabled": not item.get("disabled"),
        }
        for item in _dicts(value)
    ]


def _variables(value: Any) -> list[dict[str, Any]]:
    result: dict[str, dict[str, Any]] = {}
    for source, item in zip(_dicts(value), _pairs(value), strict=True):
        key = item["key"].strip()
        enabled = item["enabled"] and source.get("enabled") is not False
        # A disabled copy must not replace the variable that is in use.
        if key and (enabled or key not in result):
            secret = source.get("type") == "secret"
            result[key] = {"key": key, "value": item["value"], "secret": secret, "enabled": enabled}
    return list(result.values())


def _graphql(value: Any) -> dict[str, Any] | None:
    if not isinstance(value, dict) or not (query := _text(value.get("query"))):
        return None
    return {"mode": "graphql", "text": query, "variables": _text(value.get("variables")).strip()}


def _auth(value: Any, warnings: Counter[str]) -> dict[str, Any]:
    """Without its own authorization a request takes the one of the collection."""
    if not isinstance(value, dict) or value.get("type") is None:
        return {"type": "inherit"}
    if value["type"] == "noauth":
        return {}
    kind = value["type"]
    raw = value.get(kind)
    options = raw if isinstance(raw, dict) else {i.get("key"): i.get("value") for i in _dicts(raw)}
    match kind:
        case "bearer":
            return {"type": "bearer", "token": _text(options.get("token"))}
        case "basic":
            return {
                "type": "basic",
                "username": _text(options.get("username")),
                "password": _text(options.get("password")),
            }
        case "oauth2":
            grants = {
                "client_credentials": "client_credentials",
                "password_credentials": "password",
                "password": "password",
            }
            return {
                "type": "oauth2",
                "token": _text(options.get("accessToken")),
                "token_url": _text(options.get("accessTokenUrl")),
                "auth_url": _text(options.get("authUrl")),
                "client_id": _text(options.get("clientId")),
                "client_secret": _text(options.get("clientSecret")),
                "scope": _text(options.get("scope")),
                "grant": grants.get(_text(options.get("grant_type")), "authorization_code"),
                "username": _text(options.get("username")),
                "password": _text(options.get("password")),
            }
        case "apikey":
            return {
                "type": "api_key",
                "key": _text(options.get("key")),
                "value": _text(options.get("value")),
                "placement": "query" if options.get("in") == "query" else "header",
            }
    warnings["auth_skipped"] += 1
    return {}


def _body(value: Any, warnings: Counter[str]) -> dict[str, Any]:
    if not isinstance(value, dict) or value.get("disabled"):
        return {}
    mode = value.get("mode")
    match mode:
        case "raw":
            language = ((value.get("options") or {}).get("raw") or {}).get("language")
            text = _text(value.get("raw"))
            if not text:
                return {}
            looks_json = language is None and text.lstrip().startswith(("{", "["))
            mode = "json" if looks_json else language if language in ("json", "xml") else "text"
            return {"mode": mode, "text": text}
        case "urlencoded":
            return {"mode": "form", "fields": _pairs(value.get("urlencoded"))}
        case "formdata":
            fields = []
            for source, item in zip(
                _dicts(value.get("formdata")), _pairs(value.get("formdata")), strict=True
            ):
                if source.get("type") == "file":
                    warnings["files_skipped"] += 1
                    item |= {"type": "file", "value": ""}
                fields.append(item)
            return {"mode": "multipart", "fields": fields}
        case "file":
            warnings["files_skipped"] += 1
            return {"mode": "file"}
        case "graphql" if body := _graphql(value.get("graphql")):
            return body
        case None:
            return {}
    warnings["bodies_skipped"] += 1
    return {}


def _url(value: Any) -> tuple[str, list[dict[str, Any]], list[dict[str, Any]]]:
    if not isinstance(value, dict):
        return _text(value), [], []
    raw = _text(value.get("raw"))
    if not raw:
        host, path = value.get("host") or "", value.get("path") or ""
        host = ".".join(map(_text, host)) if isinstance(host, list) else _text(host)
        path = "/".join(map(_text, path)) if isinstance(path, list) else _text(path)
        raw = f"{host}/{path}" if path else host
    params = _pairs(value.get("query"))
    if params:
        raw = raw.partition("?")[0]
    return raw, params, _pairs(value.get("variable"))


def _scripts(events: Any) -> dict[str, str]:
    scripts = {}
    for event in _dicts(events):
        key = {"prerequest": "pre", "test": "post"}.get(event.get("listen"))
        script = event.get("script")
        if key and isinstance(script, dict):
            lines = script.get("exec")
            text = "\n".join(map(_text, lines)) if isinstance(lines, list) else _text(lines)
            scripts[key] = text[:100_000]
    return scripts


def parse_environment(document: dict[str, Any]) -> ImportedEnvironment | None:
    """Return None when the document is not an exported environment or a set of globals."""
    if isinstance(document.get("environment"), dict):
        document = document["environment"]
    if not isinstance(document.get("values"), list) or "item" in document:
        return None
    name = _text(document.get("name")).strip()[:200] or "Postman"
    return ImportedEnvironment(name=name, variables=_variables(document["values"]))


def parse_collection(document: dict[str, Any]) -> ImportedCollection:
    if isinstance(document.get("collection"), dict):
        document = document["collection"]
    info = document.get("info")
    if not isinstance(info, dict) or not isinstance(document.get("item"), list):
        raise AppError(
            422, "unsupported_import", "Not a Postman collection (v2.0, v2.1) or environment"
        )
    result = ImportedCollection(name=_text(info.get("name")).strip()[:200] or "Postman")
    result.variables = _variables(document.get("variable"))
    if document.get("event"):
        # Scripts of a whole collection have no place here.
        result.warnings["scripts_skipped"] += 1
    if document.get("auth"):
        result.auth = _auth(document["auth"], result.warnings)
    _collect(document["item"], "", None, result, 0)
    result.folders = [path for path in result.folders if path]
    return result


def _collect(items: Any, prefix: str, auth: Any, result: ImportedCollection, depth: int) -> None:
    if depth > MAX_DEPTH:
        raise AppError(422, "unsupported_import", "Folders are nested too deeply")
    for item in _dicts(items):
        name = _text(item.get("name")).strip() or "Request"
        if "item" in item:
            if item.get("event"):
                result.warnings["scripts_skipped"] += 1
            folder = name.replace("/", "-")[:70]
            path = f"{prefix}/{folder}" if prefix else folder
            result.folders.append(path)
            _collect(item["item"], path, item.get("auth") or auth, result, depth + 1)
            continue
        request = item.get("request")
        if isinstance(request, str):
            request = {"url": request}
        if not isinstance(request, dict):
            result.warnings["requests_skipped"] += 1
            continue
        url, params, path_params = _url(request.get("url"))
        try:
            spec = RequestSpec.model_validate(
                {
                    "method": request.get("method") or "GET",
                    "url": url,
                    "params": params,
                    "path_params": path_params,
                    "headers": _pairs(request.get("header")),
                    "auth": _auth(request.get("auth") or auth, result.warnings),
                    "body": _body(request.get("body"), result.warnings),
                    "scripts": _scripts(item.get("event")),
                }
            )
        except ValidationError:
            result.warnings["requests_skipped"] += 1
            continue
        if prefix:
            result.folder_of[len(result.requests)] = prefix
        result.requests.append((name[:200], spec))


def _export_pairs(items: list[Any]) -> list[dict[str, Any]]:
    return [
        {"key": item.key, "value": item.value, **({} if item.enabled else {"disabled": True})}
        for item in items
    ]


def _export_auth(auth: Auth) -> dict[str, Any] | None:
    values: dict[str, str]
    match auth.type:
        case "inherit":
            return None
        case "none":
            return {"type": "noauth"}
        case "bearer":
            kind, values = "bearer", {"token": auth.token}
        case "basic":
            kind, values = "basic", {"username": auth.username, "password": auth.password}
        case "api_key":
            kind = "apikey"
            values = {"key": auth.key, "value": auth.value, "in": auth.placement}
        case "oauth2":
            kind = "oauth2"
            values = {
                "accessToken": auth.token,
                "accessTokenUrl": auth.token_url,
                "authUrl": auth.auth_url,
                "clientId": auth.client_id,
                "clientSecret": auth.client_secret,
                "scope": auth.scope,
                "grant_type": auth.grant,
            }
    return {
        "type": kind,
        kind: [{"key": key, "value": value, "type": "string"} for key, value in values.items()],
    }


def _export_body(spec: RequestSpec) -> dict[str, Any] | None:
    body = spec.body
    match body.mode:
        case "graphql":
            return {
                "mode": "graphql",
                "graphql": {"query": body.text, "variables": body.variables},
            }
        case "json" | "xml" | "yaml" | "text":
            language = body.mode if body.mode in ("json", "xml") else "text"
            return {
                "mode": "raw",
                "raw": body.text,
                "options": {"raw": {"language": language}},
            }
        case "form":
            return {"mode": "urlencoded", "urlencoded": _export_pairs(body.fields)}
        case "multipart":
            fields = _export_pairs(body.fields)
            for field_, exported in zip(body.fields, fields, strict=True):
                exported["type"] = field_.type
                if field_.type == "file":
                    del exported["value"]
                    exported["src"] = field_.file_name
            return {"mode": "formdata", "formdata": fields}
        case "file":
            return {"mode": "file", "file": {"src": body.file_name}}
    return None


def build_collection(
    name: str,
    requests: list[tuple[str, RequestSpec]],
    collection_auth: Auth | None = None,
    folders: list[str] | None = None,
    folder_of: dict[int, str] | None = None,
) -> dict[str, Any]:
    items: list[dict[str, Any]] = []
    tree: dict[str, list[dict[str, Any]]] = {"": items}
    for path in folders or []:
        parent, _, title = path.rpartition("/")
        tree[path] = []
        tree.setdefault(parent, items).append({"name": title, "item": tree[path]})
    for index, (request_name, spec) in enumerate(requests):
        base, _, inline = spec.url.partition("?")
        query = [
            {"key": key, "value": value}
            for key, _, value in (part.partition("=") for part in inline.split("&") if part)
        ] + _export_pairs(spec.params)
        active = "&".join(f"{i['key']}={i['value']}" for i in query if not i.get("disabled"))
        request: dict[str, Any] = {
            "method": spec.method,
            "header": _export_pairs(spec.headers),
            "url": {"raw": f"{base}?{active}" if active else base, "query": query},
        }
        if spec.path_params:
            request["url"]["variable"] = _export_pairs(spec.path_params)
        if auth := _export_auth(spec.auth):
            request["auth"] = auth
        if body := _export_body(spec):
            request["body"] = body
        item: dict[str, Any] = {"name": request_name, "request": request, "response": []}
        events = [
            {"listen": listen, "script": {"type": "text/javascript", "exec": text.split("\n")}}
            for listen, text in (("prerequest", spec.scripts.pre), ("test", spec.scripts.post))
            if text.strip()
        ]
        if events:
            item["event"] = events
        tree.get((folder_of or {}).get(index, ""), items).append(item)
    document: dict[str, Any] = {"info": {"name": name, "schema": SCHEMA}, "item": items}
    if collection_auth and (auth := _export_auth(collection_auth)):
        document["auth"] = auth
    return document
