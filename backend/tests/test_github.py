import base64
import io
import json
import zipfile

import httpx
import pytest

from app.modules.github.tokens import KeyringTokens


class Tokens:
    def __init__(self, token=None):
        self.token = token

    def get(self):
        return self.token

    def set(self, token):
        self.token = token

    def delete(self):
        self.token = None


class Fake:
    """Answers in place of GitHub and records what was asked."""

    def __init__(self):
        self.routes = {}
        self.seen = []

    def __call__(self, request):
        self.seen.append(request)
        answer = self.routes.get(f"{request.method} {request.url.host}{request.url.path}")
        if answer is None:
            return httpx.Response(404)
        if isinstance(answer, httpx.Response):
            return answer
        return httpx.Response(200, json=answer)


@pytest.fixture
def github(client):
    fake = Fake()
    client.app.state.github_transport = httpx.MockTransport(fake)
    client.app.state.github_tokens = Tokens()
    return fake


@pytest.fixture
def signed_in(client, github):
    client.app.state.github_tokens.token = "gho_test"
    return github


def test_signs_in_with_a_code(client, github):
    github.routes["POST github.com/login/device/code"] = {
        "device_code": "device",
        "user_code": "ABCD-1234",
        "verification_uri": "https://github.com/login/device",
        "interval": 5,
        "expires_in": 900,
    }
    code = client.post("/api/github/login").json()
    assert code["user_code"] == "ABCD-1234"
    assert "device" not in json.dumps({k: v for k, v in code.items() if k != "verification_uri"})

    url = "POST github.com/login/oauth/access_token"
    github.routes[url] = {"error": "authorization_pending"}
    assert client.post("/api/github/login/poll").json()["state"] == "pending"
    github.routes[url] = {"error": "slow_down"}
    assert client.post("/api/github/login/poll").json() == {"state": "pending", "interval": 10}
    github.routes[url] = {"access_token": "gho_secret"}
    answer = client.post("/api/github/login/poll")
    assert answer.json()["state"] == "connected"
    assert "gho_secret" not in answer.text
    assert client.app.state.github_tokens.token == "gho_secret"
    assert client.post("/api/github/login/poll").json()["state"] == "expired"


@pytest.mark.parametrize(
    ("error", "state"), [("expired_token", "expired"), ("access_denied", "denied")]
)
def test_reports_a_failed_sign_in(client, github, error, state):
    github.routes["POST github.com/login/device/code"] = {
        "device_code": "d",
        "user_code": "c",
        "verification_uri": "https://github.com/login/device",
        "interval": 5,
        "expires_in": 900,
    }
    client.post("/api/github/login")
    github.routes["POST github.com/login/oauth/access_token"] = {"error": error}
    assert client.post("/api/github/login/poll").json()["state"] == state


def test_shows_the_account_and_signs_out(client, signed_in):
    signed_in.routes["GET api.github.com/user"] = {
        "login": "octo",
        "name": "Octo Cat",
        "avatar_url": "https://avatars.githubusercontent.com/u/1?v=4",
    }
    signed_in.routes["GET avatars.githubusercontent.com/u/1"] = httpx.Response(
        200, content=b"\x89PNG123"
    )
    account = client.get("/api/github/account").json()
    assert account["login"] == "octo"
    assert account["avatar"].startswith("data:image/png;base64,")
    picture = signed_in.seen[-1]
    assert "Authorization" not in picture.headers
    assert client.delete("/api/github/login").status_code == 204
    assert client.get("/api/github/account").json()["connected"] is False
    assert client.get("/api/github/gist").json()["error"]["code"] == "github_not_connected"


def test_forgets_a_revoked_token(client, signed_in):
    signed_in.routes["GET api.github.com/user"] = httpx.Response(401)
    assert client.get("/api/github/account").json()["connected"] is False
    assert client.app.state.github_tokens.token is None


def test_reports_that_github_is_away(client, signed_in):
    def fail(request):
        raise httpx.ConnectError("offline")

    client.app.state.github_transport = httpx.MockTransport(fail)
    assert client.get("/api/github/account").json()["error"]["code"] == "github_unreachable"
    assert client.app.state.github_tokens.token == "gho_test"


def test_gist_backup_has_no_secrets_and_restores(client, signed_in, project, collection):
    spec = {
        "url": "https://x.dev",
        "headers": [
            {"key": "Authorization", "value": "Bearer literal-header"},
            {"key": "X-Api-Key", "value": "{{api_key}}"},
        ],
        "auth": {"type": "bearer", "token": "literal-token"},
    }
    saved = {"collection_id": collection, "name": "one", "spec": spec}
    assert client.post("/api/requests", json=saved).status_code == 201
    environment = {
        "project_id": project,
        "name": "Prod",
        "variables": [{"key": "password", "value": "literal-secret", "secret": True}],
    }
    assert client.post("/api/environments", json=environment).status_code == 201

    signed_in.routes["GET api.github.com/gists"] = []
    made = {"id": "g1", "html_url": "https://gist.github.com/g1", "updated_at": "2026-12-25"}
    signed_in.routes["POST api.github.com/gists"] = made
    assert client.post("/api/github/gist").json()["url"] == made["html_url"]
    sent = json.loads(signed_in.seen[-1].content)
    assert sent["public"] is False
    content = sent["files"]["apiforge-backup.b64"]["content"]
    with zipfile.ZipFile(io.BytesIO(base64.b64decode(content))) as archive:
        text = archive.read("backup.json").decode()
    assert "literal" not in text
    assert "{{api_key}}" in text

    listed = {**made, "description": "APIForge backup", "files": {"apiforge-backup.b64": {}}}
    signed_in.routes["GET api.github.com/gists"] = [listed]
    signed_in.routes["PATCH api.github.com/gists/g1"] = made
    assert client.post("/api/github/gist").json()["exists"] is True
    signed_in.routes["GET api.github.com/gists/g1"] = {
        "files": {"apiforge-backup.b64": {"content": content}}
    }
    restored = client.post("/api/github/gist/restore")
    assert restored.status_code == 201
    assert len(restored.json()) == 1


def test_reports_a_missing_or_broken_backup(client, signed_in):
    signed_in.routes["GET api.github.com/gists"] = []
    assert client.get("/api/github/gist").json() == {
        "exists": False,
        "url": None,
        "updated_at": None,
    }
    answer = client.post("/api/github/gist/restore")
    assert answer.json()["error"]["code"] == "github_no_backup"
    listed = {"id": "g", "description": "APIForge backup", "files": {"apiforge-backup.b64": {}}}
    signed_in.routes["GET api.github.com/gists"] = [listed]
    signed_in.routes["GET api.github.com/gists/g"] = {
        "files": {"apiforge-backup.b64": {"content": "not base64!"}}
    }
    answer = client.post("/api/github/gist/restore")
    assert answer.json()["error"]["code"] == "invalid_backup"


def test_reads_a_description_from_a_repository(client, signed_in):
    signed_in.routes["GET api.github.com/user/repos"] = [{"full_name": "me/shop", "private": True}]
    assert client.get("/api/github/repositories").json() == {
        "items": [{"full_name": "me/shop", "private": True}],
        "next_page": None,
    }
    tree = [{"type": "blob", "path": p} for p in ("a.json", "docs/openapi.yaml", "main.py")]
    signed_in.routes["GET api.github.com/repos/me/shop/git/trees/HEAD"] = {"tree": tree}
    files = client.get("/api/github/repositories/me/shop/files").json()
    assert files["items"] == ["docs/openapi.yaml", "a.json"]
    signed_in.routes["GET api.github.com/repos/me/shop/contents/docs/openapi.yaml"] = (
        httpx.Response(200, content=b"openapi: 3.0.0")
    )
    url = "/api/github/repositories/me/shop/file"
    answer = client.get(url, params={"path": "docs/openapi.yaml"})
    assert answer.json() == {"content": "openapi: 3.0.0"}
    assert client.get(url, params={"path": "../secret"}).status_code == 422
    assert client.get("/api/github/repositories/me/gone/files").status_code == 404


def test_keeps_the_token_in_the_system_store(monkeypatch):
    saved = {}
    monkeypatch.setattr("keyring.get_password", lambda s, a: saved.get((s, a)))
    monkeypatch.setattr("keyring.set_password", lambda s, a, v: saved.__setitem__((s, a), v))
    monkeypatch.setattr("keyring.delete_password", lambda s, a: saved.pop((s, a)))
    store = KeyringTokens("folder")
    store.set("t")
    assert store.get() == "t"
    store.delete()
    assert store.get() is None
