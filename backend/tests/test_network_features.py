import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest

from app.core.errors import AppError
from app.engine.network import NetworkSettings, check_connection, proxy_for, tls_context
from app.modules.runs.data import read_rows


class Provider(BaseHTTPRequestHandler):
    """A token endpoint and a page that sets a cookie."""

    def log_message(self, *args):
        pass

    def _reply(self, status, body, headers=()):
        self.send_response(status)
        for name, value in headers:
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/login":
            self._reply(200, b"ok", [("Set-Cookie", "sid=abc; Path=/")])
        else:
            seen = {key.lower(): value for key, value in self.headers.items()}
            self._reply(200, json.dumps(seen).encode())

    def do_POST(self):
        form = parse_qs(self.rfile.read(int(self.headers["Content-Length"])).decode())
        self.server.forms.append({key: values[0] for key, values in form.items()})
        if form.get("username") == ["wrong"]:
            self._reply(400, b'{"error": "invalid_grant"}')
        else:
            self._reply(200, b'{"access_token": "T-1", "expires_in": 3600}')


@pytest.fixture
def provider():
    server = ThreadingHTTPServer(("127.0.0.1", 0), Provider)
    server.daemon_threads = True
    server.forms = []
    threading.Thread(target=server.serve_forever, args=(0.05,), daemon=True).start()
    server.url = f"http://127.0.0.1:{server.server_port}"
    yield server
    server.shutdown()


def execute(client, project, **spec):
    return client.post("/api/execute", json={"project_id": project, "spec": spec}).json()


def test_cookies_stay_between_requests_until_deleted(client, project, provider):
    execute(client, project, url=f"{provider.url}/login")
    assert '"cookie": "sid=abc"' in execute(client, project, url=provider.url)["body"]
    off = execute(client, project, url=provider.url, options={"use_cookies": False})
    assert "cookie" not in off["body"]
    path = f"/api/projects/{project}/cookies"
    [cookie] = client.get(path).json()
    assert (cookie["name"], cookie["domain"]) == ("sid", "127.0.0.1")
    params = {"name": "sid", "domain": cookie["domain"], "path": cookie["path"]}
    assert client.delete(path, params=params).status_code == 204
    assert client.get(path).json() == []


def test_oauth_fetches_and_reuses_a_token(client, project, provider):
    auth = {"type": "oauth2", "token_url": provider.url, "client_id": "id", "scope": "read"}
    for _ in range(2):
        result = execute(client, project, url=provider.url, auth=auth)
        assert "Bearer T-1" in result["body"]
    assert provider.forms == [
        {"grant_type": "client_credentials", "client_id": "id", "scope": "read"}
    ]
    wrong = {**auth, "grant": "password", "username": "wrong", "password": "p"}
    failed = execute(client, project, url=provider.url, auth=wrong)
    assert failed["error"]["details"]["reason"] == "invalid_grant"


def test_oauth_sign_in_with_pkce(client, project, provider):
    auth = {
        "type": "oauth2",
        "grant": "authorization_code",
        "auth_url": f"{provider.url}/authorize",
        "token_url": provider.url,
        "client_id": "id",
        "redirect_port": 8799,
    }
    started = client.post("/api/oauth/login", json={"project_id": project, "auth": auth}).json()
    query = parse_qs(urlsplit(started["url"]).query)
    assert query["code_challenge_method"] == ["S256"]
    assert client.get("/api/oauth/login").json()["state"] == "pending"
    callback = started["redirect_uri"]
    assert httpx.get(f"{callback}?code=c&state=forged").status_code == 404
    page = httpx.get(f"{callback}?code=c&state={query['state'][0]}")
    assert "Signed in" in page.text
    status = client.get("/api/oauth/login").json()
    assert (status["state"], status["token"]["access_token"]) == ("done", "T-1")
    assert provider.forms[-1]["code_verifier"]


def test_network_settings_and_check(client, project, provider):
    assert client.get("/api/network/settings").json()["proxy_mode"] == "system"
    saved = {"proxy_mode": "custom", "proxy_url": "http://127.0.0.1:1"}
    assert client.put("/api/network/settings", json=saved).status_code == 200
    data = {"project_id": project, "url": provider.url}
    steps = client.post("/api/network/check", json=data).json()
    assert [(s["name"], s["ok"]) for s in steps] == [("dns", True), ("tcp", True)]
    far = check_connection(NetworkSettings(**saved), "http://example.invalid")
    assert [(s.name, s.ok) for s in far] == [("proxy", True), ("dns", True), ("tcp", False)]
    assert check_connection(NetworkSettings(), "http://:x")[0].detail == "invalid_url"


def test_proxy_rules_and_certificate_errors():
    custom = NetworkSettings(proxy_mode="custom", proxy_url="http://p:3128", no_proxy="*.corp")
    assert proxy_for(custom, "https://a.example") == "http://p:3128"
    assert proxy_for(custom, "https://a.corp") is None
    assert proxy_for(NetworkSettings(proxy_mode="none"), "https://a.example") is None
    with pytest.raises(AppError) as error:
        tls_context(NetworkSettings(ca_file="absent.pem"), "https://a", True)
    assert error.value.code == "certificate_unreadable"


def test_data_rows():
    assert read_rows("﻿a,b\n1,2\n", "csv") == [{"a": "1", "b": "2"}]
    assert read_rows("a;b\n1;x,y\n", "csv") == [{"a": "1", "b": "x,y"}]
    assert read_rows('[{"a": 1, "b": "t"}]', "json") == [{"a": "1", "b": "t"}]
    for content, kind in (("a\n", "csv"), ("{}", "json"), ("nope", "json")):
        with pytest.raises(AppError):
            read_rows(content, kind)


def test_a_run_repeats_the_collection_for_every_row(client, collection, add_request, echo_url):
    add_request("Один", url=f"{echo_url}/{{{{id}}}}")
    run = client.post(f"/api/collections/{collection}/runs", json={"data": "id\n7\n8\n"}).json()
    assert run["total"] == 2
    deadline = time.monotonic() + 10
    while (found := client.get(f"/api/runs/{run['id']}").json())["status"] == "running":
        assert time.monotonic() < deadline
        time.sleep(0.02)
    assert [(r["iteration"], r["url"].rsplit("/", 1)[1]) for r in found["results"]] == [
        (1, "7"),
        (2, "8"),
    ]


def test_folders_move_with_their_requests(client, project, collection):
    base = f"/api/collections/{collection}/folders"
    spec = {"url": "http://x"}
    body = {"collection_id": collection, "name": "r", "spec": spec, "folder": "a/b"}
    assert client.post("/api/requests", json=body).json()["folder"] == "a/b"
    renamed = client.post(f"{base}/rename", json={"old_path": "a", "new_path": "c"}).json()
    assert renamed["folders"] == ["c", "c/b"]
    assert renamed["requests"][0]["folder"] == "c/b"
    assert client.post(base, json={"path": "d"}).json()["folders"] == ["c", "c/b", "d"]
    taken = client.post(f"{base}/rename", json={"old_path": "d", "new_path": "c"})
    assert taken.json()["error"]["code"] == "duplicate_folder"
    exported = client.get(f"/api/collections/{collection}/export/postman").json()
    assert exported["item"][0]["item"][0]["item"][0]["name"] == "r"
    left = client.post(f"{base}/delete", json={"path": "c"}).json()
    assert (left["folders"], left["requests"]) == (["d"], [])
