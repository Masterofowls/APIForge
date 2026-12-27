import itertools
import json
import sqlite3

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from app.modules.sync.merge import digest, merge
from tests.conftest import TOKEN


class Gists:
    """One account with its gists, shared by every computer."""

    def __init__(self):
        self.gist = None
        self.version = itertools.count(1)

    def __call__(self, request):
        path = request.url.path
        if request.method == "GET" and path == "/gists":
            return httpx.Response(200, json=[self.gist] if self.gist else [])
        if request.method == "GET":
            return httpx.Response(200, json=self.gist)
        body = json.loads(request.content)
        previous = self.gist or {}
        self.gist = {
            "id": "g1",
            "html_url": "https://gist.github.com/g1",
            "description": body.get("description") or previous.get("description"),
            "files": body["files"],
            "updated_at": str(next(self.version)),
        }
        return httpx.Response(200, json=self.gist)

    @property
    def content(self):
        return self.gist["files"]["apiforge-sync.json"]["content"]


class Tokens:
    def get(self):
        return "gho_test"


@pytest.fixture
def gists():
    return Gists()


@pytest.fixture
def computer(tmp_path, gists):
    opened = []

    def make(name):
        settings = Settings(token=TOKEN, data_dir=tmp_path / name)
        test = TestClient(
            create_app(settings),
            base_url="http://127.0.0.1",
            headers={"X-APIForge-Token": TOKEN},
        )
        test.__enter__()
        opened.append(test)
        test.app.state.github_transport = httpx.MockTransport(gists)
        test.app.state.github_tokens = Tokens()
        return test

    yield make
    for test in opened:
        test.__exit__(None, None, None)


def sync(client):
    response = client.post("/api/github/sync")
    assert response.status_code == 200, response.text
    return response.json()


def project_of(client):
    return client.post("/api/projects/default", json={"name": "Main"}).json()["id"]


def collections(client):
    return client.get(f"/api/projects/{project_of(client)}/collections").json()


def requests_of(client):
    return {
        item["name"]: client.get(f"/api/requests/{item['id']}").json()
        for collection in collections(client)
        for item in collection["requests"]
    }


def add_request(client, collection_id, name, url="http://x", **spec):
    body = {"collection_id": collection_id, "name": name, "spec": {"url": url, **spec}}
    response = client.post("/api/requests", json=body)
    assert response.status_code == 201, response.text
    return response.json()["id"]


def add_collection(client, name="Orders"):
    body = {"project_id": project_of(client), "name": name}
    return client.post("/api/collections", json=body).json()["id"]


def edit(client, request_id, url):
    current = client.get(f"/api/requests/{request_id}").json()
    spec = {**current["spec"], "url": url}
    assert client.patch(f"/api/requests/{request_id}", json={"spec": spec}).status_code == 200


def test_two_computers_end_up_with_the_same_data_and_keep_their_secrets(computer, gists):
    first, second = computer("a"), computer("b")
    project_of(second)
    collection = add_collection(first)
    request = add_request(first, collection, "List", auth={"type": "bearer", "token": "s3cret"})
    variables = [
        {"key": "host", "value": "example.test"},
        {"key": "password", "value": "hunter2", "secret": True},
    ]
    first.post(
        "/api/environments",
        json={"project_id": project_of(first), "name": "Local", "variables": variables},
    )
    assert sync(first)["sent"] == 4
    assert "s3cret" not in gists.content and "hunter2" not in gists.content

    assert sync(second)["received"] > 0
    # The first project of the second computer is the same project.
    assert [p["name"] for p in second.get("/api/projects").json()] == ["Main"]
    assert list(requests_of(second)) == ["List"]
    edit(second, requests_of(second)["List"]["id"], "http://changed")
    sync(second)
    sync(first)
    changed = requests_of(first)["List"]["spec"]
    assert (changed["url"], changed["auth"]["token"]) == ("http://changed", "s3cret")
    with sqlite3.connect(first.app.state.settings.data_dir / "apiforge.db") as database:
        assert "hunter2" in str(database.execute("SELECT variables FROM environments").fetchall())

    # Nothing changed, nothing is written.
    version = gists.gist["updated_at"]
    assert sync(first) | {"synced_at": ""} == sync(second) | {"synced_at": ""}
    assert gists.gist["updated_at"] == version

    assert first.delete(f"/api/requests/{request}").status_code == 204
    sync(first)
    sync(second)
    assert requests_of(second) == {}


def test_both_versions_stay_after_a_conflict(computer):
    first, second = computer("a"), computer("b")
    request = add_request(first, add_collection(first), "List")
    sync(first)
    sync(second)
    edit(first, request, "http://mine")
    edit(second, requests_of(second)["List"]["id"], "http://theirs")
    sync(second)
    assert sync(first)["conflicts"] == 1
    urls = {name: item["spec"]["url"] for name, item in requests_of(first).items()}
    assert urls == {"List": "http://mine", "List (GitHub)": "http://theirs"}
    sync(second)
    assert set(requests_of(second)) == {"List", "List (GitHub)"}


def test_a_request_added_to_a_deleted_collection_keeps_it(computer):
    first, second = computer("a"), computer("b")
    collection = add_collection(first)
    sync(first)
    sync(second)
    first.delete(f"/api/collections/{collection}")
    add_request(second, collections(second)[0]["id"], "New")
    sync(second)
    sync(first)
    assert list(requests_of(first)) == ["New"]


def test_an_overwritten_copy_loses_nothing(computer, gists):
    first = computer("a")
    add_request(first, add_collection(first), "List")
    sync(first)
    empty = {"format": "apiforge-sync", "version": 1, "entities": {}, "deleted": [], "files": []}
    gists.gist["files"]["apiforge-sync.json"]["content"] = json.dumps(empty)
    sync(first)
    assert list(requests_of(first)) == ["List"]
    assert "List" in gists.content


def test_attached_files_travel(computer):
    first, second = computer("a"), computer("b")
    stored = first.post("/api/files", files={"file": ("a.bin", b"\x00\x01")}).json()
    body = {"mode": "file", "file_id": stored["id"], "file_name": "a.bin"}
    add_request(first, add_collection(first), "Upload", method="POST", body=body)
    sync(first)
    sync(second)
    assert (second.app.state.settings.files_dir / stored["id"]).read_bytes() == b"\x00\x01"


@pytest.mark.parametrize("content", ["not json", "{}", '{"format": "other", "version": 1}'])
def test_refuses_a_broken_copy_and_keeps_the_data(computer, gists, content):
    first = computer("a")
    add_collection(first)
    sync(first)
    gists.gist["files"]["apiforge-sync.json"]["content"] = content
    response = first.post("/api/github/sync")
    assert response.json()["error"]["code"] == "invalid_sync"
    assert len(collections(first)) == 1


def test_remembers_the_automatic_sync(computer):
    first = computer("a")
    assert first.get("/api/github/sync").json() == {"auto": False, "url": None, "synced_at": None}
    assert first.put("/api/github/sync", json={"auto": True}).json()["auto"] is True
    sync(first)
    state = first.get("/api/github/sync").json()
    assert state["auto"] is True and state["url"] and state["synced_at"]


def test_merge_believes_only_marked_deletions():
    mine = {
        "project:p": {"id": "p"},
        "collection:c": {"id": "c", "project_id": "p"},
        "request:r": {"id": "r", "collection_id": "c", "name": "a"},
    }
    agreed = {key: digest(value) for key, value in mine.items()}
    assert "request:r" in merge(agreed, mine, {}, set(), str).entities
    assert "request:r" not in merge(agreed, mine, {}, {"request:r"}, str).entities
