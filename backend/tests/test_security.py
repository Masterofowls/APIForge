import pytest
from pydantic import ValidationError

from app.core.config import Settings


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


def test_allows_desktop_origin(client):
    preflight = {
        "Origin": "http://tauri.localhost",
        "Access-Control-Request-Method": "PATCH",
        "Access-Control-Request-Headers": "x-apiforge-token,content-type",
    }
    response = client.options("/api/projects", headers=preflight)
    assert response.headers["access-control-allow-origin"] == "http://tauri.localhost"


def test_token_is_required_at_startup(tmp_path):
    with pytest.raises(ValidationError):
        Settings(token="short", data_dir=tmp_path)


def test_validation_error_does_not_echo_the_value(client, project):
    data = {"project_id": project, "name": "x", "variables": [{"key": "bad key", "value": "s3cr"}]}
    response = client.post("/api/environments", json=data)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_failed"
    assert "s3cr" not in response.text
