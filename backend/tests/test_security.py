import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import Settings
from app.main import create_app


def test_rejects_missing_and_wrong_token(client):
    client.headers.pop("X-APIForge-Token")
    assert client.get("/api/projects").status_code == 401
    wrong = client.get("/api/projects", headers={"X-APIForge-Token": "nope"})
    assert wrong.status_code == 401
    assert wrong.json()["error"]["code"] == "unauthorized"


def test_health_is_open(client):
    client.headers.pop("X-APIForge-Token")
    assert client.get("/api/health").json() == {"status": "ok"}


def test_rejects_foreign_host_and_origin(client):
    assert client.get("/api/health", headers={"Host": "evil.example"}).status_code == 400
    preflight = {"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"}
    response = client.options("/api/projects", headers=preflight)
    assert "access-control-allow-origin" not in response.headers


@pytest.mark.parametrize("dev", [True, False])
def test_allows_the_web_interface_only_in_development(tmp_path, dev):
    origin = "http://127.0.0.1:5173"
    settings = Settings(token="test-token-1234567890", data_dir=tmp_path, dev=dev)
    preflight = {
        "Origin": origin,
        "Access-Control-Request-Method": "PATCH",
        "Access-Control-Request-Headers": "x-apiforge-token,content-type",
    }
    with TestClient(create_app(settings), base_url="http://127.0.0.1") as client:
        response = client.options("/api/projects", headers=preflight)
    assert response.headers.get("access-control-allow-origin") == (origin if dev else None)


def test_token_is_required_at_startup(tmp_path):
    with pytest.raises(ValidationError):
        Settings(token="short", data_dir=tmp_path)


def test_validation_error_does_not_echo_the_value(client, project):
    data = {"project_id": project, "name": "x", "variables": [{"key": "bad key", "value": "s3cr"}]}
    response = client.post("/api/environments", json=data)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_failed"
    assert "s3cr" not in response.text
