"""OpenAPI 3.x and Swagger 2.0 descriptions -> collection."""

import json
import re
from collections import Counter
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urljoin

from pydantic import ValidationError

from app.engine.spec import RequestSpec

METHODS = ("get", "post", "put", "patch", "delete", "head", "options", "trace")
MAX_OPERATIONS = 5000
MAX_DEPTH = 8
MAX_NODES = 2000
_FORMATS = {
    "date-time": "2026-01-01T00:00:00Z",
    "date": "2026-01-01",
    "email": "user@example.com",
    "uuid": "00000000-0000-0000-0000-000000000000",
    "uri": "https://example.com",
}


@dataclass
class ImportedApi:
    name: str
    auth: dict[str, Any] | None = None
    requests: list[tuple[str, RequestSpec]] = field(default_factory=list)
    variables: dict[str, dict[str, Any]] = field(default_factory=dict)
    warnings: Counter[str] = field(default_factory=Counter)

    def add_variable(self, key: str, value: str = "", *, secret: bool = False) -> str:
        self.variables.setdefault(
            key, {"key": key, "value": value, "secret": secret, "enabled": True}
        )
        return f"{{{{{key}}}}}"


def is_openapi(document: dict[str, Any]) -> bool:
    return isinstance(document.get("paths"), dict) and bool(
        document.get("openapi") or document.get("swagger")
    )


def _dict(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else []


def _text(value: Any) -> str:
    if value is None:
        return ""
    return value if isinstance(value, str) else json.dumps(value, ensure_ascii=False, default=str)


class _Converter:
    def __init__(self, document: dict[str, Any], source_url: str) -> None:
        self.document = document
        self.source_url = source_url
        self.nodes = 0
        name = _text(_dict(document.get("info")).get("title")).strip()[:200]
        self.result = ImportedApi(name=name or "OpenAPI")
        components = _dict(document.get("components"))
        self.schemes = _dict(
            components.get("securitySchemes") or document.get("securityDefinitions")
        )

    def resolve(self, value: Any) -> dict[str, Any]:
        """Follows local references; files next to the description are not available."""
        for _ in range(20):
            node = _dict(value)
            reference = node.get("$ref")
            if not isinstance(reference, str):
                return node
            if not reference.startswith("#/"):
                return {}
            value = self.document
            for part in reference[2:].split("/"):
                value = _dict(value).get(part.replace("~1", "/").replace("~0", "~"))
        return {}

    def base_url(self) -> str:
        servers = _list(self.document.get("servers"))
        if servers:
            server = _dict(servers[0])
            url = _text(server.get("url"))
            for name, variable in _dict(server.get("variables")).items():
                url = url.replace(f"{{{name}}}", _text(_dict(variable).get("default")))
        elif host := _text(self.document.get("host")):
            schemes = _list(self.document.get("schemes"))
            scheme = "https" if "https" in schemes or not schemes else _text(schemes[0])
            url = f"{scheme}://{host}{_text(self.document.get('basePath'))}"
        else:
            url = _text(self.document.get("basePath"))
        if not re.match(r"^[a-z][a-z0-9+.-]*://", url, re.IGNORECASE):
            url = urljoin(self.source_url or "http://localhost/", url or "/")
        return url.rstrip("/")

    def example(self, schema: Any, depth: int = 0) -> Any:
        self.nodes += 1
        node = self.resolve(schema)
        if depth > MAX_DEPTH or self.nodes > MAX_NODES:
            return None
        for key in ("example", "default", "const"):
            if key in node:
                return node[key]
        for key in ("examples", "enum"):
            if values := _list(node.get(key)):
                return values[0]
        if parts := _list(node.get("allOf")):
            merged: dict[str, Any] = {}
            for part in [*parts, {k: v for k, v in node.items() if k != "allOf"}]:
                value = self.example(part, depth + 1)
                if isinstance(value, dict):
                    merged |= value
                elif value is not None and not merged:
                    return value
            return merged
        for key in ("oneOf", "anyOf"):
            if options := _list(node.get(key)):
                return self.example(options[0], depth + 1)
        kind = node.get("type")
        if isinstance(kind, list):
            kind = next((item for item in kind if item != "null"), None)
        if kind == "object" or "properties" in node:
            return {
                name: self.example(item, depth + 1)
                for name, item in _dict(node.get("properties")).items()
                if not self.resolve(item).get("readOnly")
            }
        match kind:
            case "array":
                item = self.example(node.get("items"), depth + 1)
                return [] if item is None else [item]
            case "integer" | "number":
                return node.get("minimum", 0)
            case "boolean":
                return True
            case "string":
                return _FORMATS.get(_text(node.get("format")), "string")
        return None

    def parameter_value(self, parameter: dict[str, Any]) -> str:
        if "example" in parameter:
            return _text(parameter["example"])
        for example in _dict(parameter.get("examples")).values():
            return _text(self.resolve(example).get("value"))
        # Swagger 2.0 describes the value in the parameter itself.
        schema = self.resolve(parameter.get("schema")) or parameter
        for key in ("example", "default"):
            if key in schema:
                return _text(schema[key])
        values = _list(schema.get("enum"))
        return _text(values[0]) if values else ""

    def media_example(self, media: dict[str, Any]) -> Any:
        if "example" in media:
            return media["example"]
        for example in _dict(media.get("examples")).values():
            return self.resolve(example).get("value")
        self.nodes = 0
        return self.example(media.get("schema"))

    def fields(self, media: dict[str, Any]) -> list[dict[str, Any]]:
        properties = _dict(self.resolve(media.get("schema")).get("properties"))
        values = _dict(self.media_example(media))
        fields = []
        for name in properties or values:
            schema = self.resolve(properties.get(name))
            items = self.resolve(schema.get("items"))
            if "binary" in (schema.get("format"), items.get("format")):
                self.result.warnings["files_skipped"] += 1
                fields.append({"key": _text(name), "type": "file"})
            else:
                fields.append({"key": _text(name), "value": _text(values.get(name))})
        return fields

    def body(self, content: dict[str, Any]) -> dict[str, Any]:
        if not content:
            return {}
        media_type = next(
            (name for name in content if "json" in name),
            next((name for name in content if "form" in name), next(iter(content))),
        )
        media = _dict(content[media_type])
        if "multipart" in media_type:
            return {"mode": "multipart", "fields": self.fields(media)}
        if "x-www-form-urlencoded" in media_type:
            return {"mode": "form", "fields": self.fields(media)}
        example = self.media_example(media)
        if "json" in media_type or media_type == "*/*":
            text = (
                ""
                if example is None
                else json.dumps(example, ensure_ascii=False, indent=2, default=str)
            )
            return {"mode": "json", "text": text}
        if media_type.startswith(("text/", "application/xml", "application/yaml")):
            mode = "xml" if "xml" in media_type else "yaml" if "yaml" in media_type else "text"
            return {"mode": mode, "text": example if isinstance(example, str) else ""}
        self.result.warnings["files_skipped"] += 1
        return {"mode": "file"}

    def auth(self, requirements: Any) -> dict[str, Any]:
        """Only the first scheme is used; the others are alternatives in most descriptions."""
        for requirement in _list(requirements):
            for name in _dict(requirement):
                scheme = self.resolve(self.schemes.get(name))
                kind = _text(scheme.get("type")).lower()
                add = self.result.add_variable
                if kind == "basic" or (
                    kind == "http" and _text(scheme.get("scheme")).lower() == "basic"
                ):
                    username = add("username")
                    return {
                        "type": "basic",
                        "username": username,
                        "password": add("password", secret=True),
                    }
                if kind in ("http", "oauth2", "openidconnect"):
                    return {"type": "bearer", "token": add("token", secret=True)}
                if kind == "apikey" and scheme.get("in") in ("header", "query"):
                    return {
                        "type": "api_key",
                        "key": _text(scheme.get("name")),
                        "value": add("api_key", secret=True),
                        "placement": scheme["in"],
                    }
                self.result.warnings["auth_skipped"] += 1
        return {"type": "none"}

    def operation(self, path: str, method: str, shared: Any, operation: dict[str, Any]) -> None:
        parameters: dict[tuple[str, str], dict[str, Any]] = {}
        for item in [*_list(shared), *_list(operation.get("parameters"))]:
            parameter = self.resolve(item)
            parameters[(_text(parameter.get("name")), _text(parameter.get("in")))] = parameter
        rows: dict[str, list[dict[str, Any]]] = {"path": [], "query": [], "header": []}
        form: dict[str, Any] = {}
        swagger_body: dict[str, Any] | None = None
        for (name, place), parameter in parameters.items():
            if place == "body":
                swagger_body = {"schema": parameter.get("schema")}
            elif place == "formData":
                is_file = parameter.get("type") == "file"
                form[name] = {**parameter, "format": "binary"} if is_file else parameter
            elif place in rows:
                enabled = place == "path" or parameter.get("required") is True
                value = self.parameter_value(parameter)
                rows[place].append({"key": name, "value": value, "enabled": enabled})
            else:
                self.result.warnings["cookies_skipped"] += 1

        content = _dict(self.resolve(operation.get("requestBody")).get("content"))
        consumes = _list(operation.get("consumes") or self.document.get("consumes"))
        if form:
            has_file = any(item.get("format") == "binary" for item in form.values())
            kind = "multipart/form-data" if has_file else "application/x-www-form-urlencoded"
            content = {kind: {"schema": {"properties": form}}}
        elif swagger_body:
            content = {_text(consumes[0]) if consumes else "application/json": swagger_body}

        auth: dict[str, Any] = {"type": "inherit"}
        if "security" in operation and operation["security"] != self.document.get("security"):
            auth = self.auth(operation["security"])
        tag = next((_text(item).strip() for item in _list(operation.get("tags"))), "")
        title = _text(operation.get("summary") or operation.get("operationId")).strip()
        title = title or f"{method.upper()} {path}"
        try:
            spec = RequestSpec.model_validate(
                {
                    "method": method,
                    "url": "{{base_url}}" + re.sub(r"\{([\w.-]+)\}", r":\1", path),
                    "path_params": rows["path"],
                    "params": rows["query"],
                    "headers": rows["header"],
                    "body": self.body(content),
                    "auth": auth,
                }
            )
        except ValidationError:
            self.result.warnings["requests_skipped"] += 1
            return
        name = f"{tag} / {title}" if tag else title
        self.result.requests.append((name[:200], spec))

    def convert(self) -> ImportedApi:
        self.result.add_variable("base_url", self.base_url())
        if self.document.get("security"):
            self.result.auth = self.auth(self.document["security"])
        for path, item in _dict(self.document.get("paths")).items():
            entry = self.resolve(item)
            for method in METHODS:
                if not isinstance(entry.get(method), dict):
                    continue
                if len(self.result.requests) >= MAX_OPERATIONS:
                    self.result.warnings["requests_skipped"] += 1
                else:
                    self.operation(_text(path), method, entry.get("parameters"), entry[method])
        return self.result


def parse_openapi(document: dict[str, Any], source_url: str = "") -> ImportedApi:
    return _Converter(document, source_url).convert()
