"""A ready collection that checks APIForge against a public echo service."""

import logging
from dataclasses import dataclass

import httpx

from app.engine.spec import RequestSpec

logger = logging.getLogger(__name__)

NAME = "Sample requests"
PROBE_TIMEOUT = 6


@dataclass(frozen=True)
class EchoService:
    name: str
    base_url: str
    basic_path: str
    basic_user: str
    basic_password: str

    def variables(self) -> dict[str, str]:
        return {
            "base_url": self.base_url,
            "basic_path": self.basic_path,
            "basic_user": self.basic_user,
            "basic_password": self.basic_password,
        }


# In order of preference: the next one is used when the previous one does not answer.
SERVICES = [
    EchoService("Postman Echo", "https://postman-echo.com", "/basic-auth", "postman", "password"),
    EchoService(
        "httpbin",
        "https://httpbin.org",
        "/basic-auth/apiforge/sample-password",
        "apiforge",
        "sample-password",
    ),
]

# Variables that do not depend on the service.
COMMON_VARIABLES = {"user": "Анна & Co", "token": "sample-token"}
SECRET_VARIABLES = {"token", "basic_password"}


def is_available(service: EchoService) -> bool:
    try:
        response = httpx.get(
            f"{service.base_url}/get", params={"probe": "1"}, timeout=PROBE_TIMEOUT
        )
        return response.status_code == 200 and response.json()["args"]["probe"] == "1"
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
        logger.warning("Sample service is unavailable name=%s cause=%s", service.name, type(exc))
        return False


def find_service() -> EchoService | None:
    return next((service for service in SERVICES if is_available(service)), None)


def _status(code: int) -> dict[str, str]:
    return {"type": "status", "operator": "equals", "expected": str(code)}


def _json(path: str, expected: str) -> dict[str, str]:
    return {"type": "json_path", "target": path, "operator": "equals", "expected": expected}


def _text(expected: str) -> dict[str, str]:
    return {"type": "body_text", "operator": "contains", "expected": expected}


def sample_requests() -> list[tuple[str, RequestSpec]]:
    user = [{"key": "user", "value": "{{user}}"}]
    specs = {
        "Query parameters": {
            "url": "{{base_url}}/get",
            "params": [*user, {"key": "skipped", "value": "1", "enabled": False}],
            "assertions": [
                _status(200),
                _json("$.args.user", "{{user}}"),
                {"type": "json_path", "target": "$.args.skipped", "operator": "not_exists"},
                {"type": "header", "target": "Content-Type", "operator": "contains"}
                | {"expected": "json"},
            ],
        },
        "Custom header": {
            "url": "{{base_url}}/headers",
            "headers": [{"key": "X-Sample", "value": "from-apiforge"}],
            "assertions": [_status(200), _text("from-apiforge")],
        },
        "JSON body": {
            "method": "POST",
            "url": "{{base_url}}/post",
            "body": {"mode": "json", "text": '{\n  "user": "{{user}}",\n  "items": [1, 2]\n}'},
            "assertions": [
                _status(200),
                _json("$.json.user", "{{user}}"),
                _json("$.json.items", "[1, 2]"),
            ],
        },
        "Form body": {
            "method": "POST",
            "url": "{{base_url}}/post",
            "body": {"mode": "form", "fields": user},
            "assertions": [_status(200), _json("$.form.user", "{{user}}")],
        },
        "Replace with PUT": {
            "method": "PUT",
            "url": "{{base_url}}/put",
            "body": {"mode": "json", "text": '{"active": true}'},
            "assertions": [_status(200), _json("$.json.active", "true")],
        },
        "Delete": {
            "method": "DELETE",
            "url": "{{base_url}}/delete",
            "assertions": [_status(200)],
        },
        "Bearer token": {
            "url": "{{base_url}}/headers",
            "auth": {"type": "bearer", "token": "{{token}}"},
            "assertions": [_status(200), _text("Bearer {{token}}")],
        },
        "Username and password": {
            "url": "{{base_url}}{{basic_path}}",
            "auth": {
                "type": "basic",
                "username": "{{basic_user}}",
                "password": "{{basic_password}}",
            },
            "assertions": [_status(200), _json("$.authenticated", "true")],
        },
        "Wrong password is rejected": {
            "url": "{{base_url}}{{basic_path}}",
            "auth": {"type": "basic", "username": "{{basic_user}}", "password": "wrong"},
            "assertions": [_status(401)],
        },
        "Missing page": {
            "url": "{{base_url}}/status/404",
            "assertions": [_status(404)],
        },
    }
    return [(name, RequestSpec.model_validate(spec)) for name, spec in specs.items()]
