import base64
import json

import pytest


@pytest.fixture
def environment(client, project):
    variables = [
        {"key": "base", "value": "http://x.dev"},
        {"key": "p", "value": 'pa"ss', "secret": True},
    ]
    data = {"project_id": project, "name": "E", "variables": variables}
    return client.post("/api/environments", json=data).json()["id"]


def preview(client, project, environment, spec, **extra):
    data = {"project_id": project, "environment_id": environment, "spec": spec, **extra}
    response = client.post("/api/preview", json=data)
    assert response.status_code == 200, response.text
    return response.json()


def test_preview_hides_secrets_until_asked(client, project, environment):
    spec = {
        "method": "POST",
        "url": "{{base}}/a/:id",
        "path_params": [{"key": "id", "value": "a/b"}],
        "auth": {"type": "basic", "username": "u", "password": "{{p}}"},
        "body": {"mode": "json", "text": '{"n": 1}'},
    }
    encoded = base64.b64encode(b'u:pa"ss').decode()
    hidden = preview(client, project, environment, spec)
    assert hidden["url"] == "http://x.dev/a/a%2Fb"
    assert hidden["has_secrets"]
    assert encoded not in json.dumps(hidden)
    headers = dict(hidden["headers"])
    assert (headers["Host"], headers["Content-Length"]) == ("x.dev", "8")
    assert headers["Authorization"] == "Basic ***"
    assert set(hidden["code"]) == {"curl", "powershell", "python", "javascript"}
    shown = preview(client, project, environment, spec, show_secrets=True)
    assert encoded in shown["code"]["curl"]


def test_preview_keeps_unknown_variables_and_missing_files(client, project, environment):
    body = {"mode": "multipart", "fields": [{"key": "f", "type": "file", "file_name": "a.txt"}]}
    shown = preview(client, project, environment, {"url": "{{host}}/x", "body": body})
    assert shown["missing_variables"] == ["host"]
    assert "{{host}}" in shown["url"]
    assert shown["parts"][0]["name"] == "f"
    assert client.get(f"/api/projects/{project}/history").json()["total"] == 0


def test_graphql_request(client, project, environment, echo_url):
    body = {"mode": "graphql", "text": "{ a }", "variables": '{"u": "{{base}}", "n": 1.10}'}
    data = {
        "project_id": project,
        "environment_id": environment,
        "spec": {"method": "POST", "url": echo_url, "body": body},
        "save_history": False,
    }
    echo = json.loads(client.post("/api/execute", json=data).json()["body"])
    assert echo["headers"]["content-type"] == "application/json"
    assert echo["body"] == '{"query": "{ a }", "variables": {"u": "http://x.dev", "n": 1.10}}'
    assert client.get(f"/api/projects/{project}/history").json()["total"] == 0
    body["variables"] = "[1]"
    error = client.post("/api/execute", json=data).json()["error"]
    assert error["code"] == "invalid_graphql_variables"


def test_collection_authorization(client, project, collection, add_request, echo_url):
    auth = {"type": "bearer", "token": "abc"}
    path = f"/api/collections/{collection}"
    assert client.patch(path, json={"auth": auth}).json()["auth"]["token"] == "abc"
    assert client.patch(path, json={"auth": {"type": "inherit"}}).status_code == 422
    spec = {"url": echo_url, "auth": {"type": "inherit"}}

    def sent(**extra):
        data = {"project_id": project, "spec": spec, **extra}
        return json.loads(client.post("/api/execute", json=data).json()["body"])["headers"]

    assert sent(collection_id=collection)["authorization"] == "Bearer abc"
    assert "authorization" not in sent()
    assert "authorization" not in sent(collection_id="deleted")
    # An entry of history has to work without the collection.
    [*_, entry] = client.get(f"/api/projects/{project}/history").json()["items"]
    detail = client.get(f"/api/history/{entry['id']}").json()
    assert detail["spec"]["auth"]["token"] == "abc"


def test_history_keeps_the_response_without_secrets(client, project, environment, echo_url):
    spec = {
        "url": f"{echo_url}/a",
        "auth": {"type": "basic", "username": "u", "password": "{{p}}"},
        "headers": [{"key": "X", "value": "{{p}}"}],
    }
    data = {"project_id": project, "environment_id": environment, "spec": spec}
    result = client.post("/api/execute", json=data).json()
    response = client.get(f"/api/history/{result['history_id']}").json()["response"]
    assert json.loads(response["body"])["headers"]["authorization"] == "Basic ***"
    assert json.loads(response["body"])["headers"]["x"] == "***"
    assert not response["truncated"]


def test_only_the_latest_responses_are_kept(client, project, echo_url, monkeypatch):
    monkeypatch.setattr("app.modules.execution.service.RESPONSE_LIMIT", 1)
    ids = [
        client.post("/api/execute", json={"project_id": project, "spec": {"url": echo_url}}).json()[
            "history_id"
        ]
        for _ in range(2)
    ]
    kept = [client.get(f"/api/history/{item}").json()["response"] is not None for item in ids]
    assert kept == [False, True]


def test_filters_a_response(client):
    body = '{"items": [{"id": 1}, {"id": 2}]}'

    def filtered(path, text=body):
        return client.post("/api/response/filter", json={"path": path, "body": text}).json()

    assert json.loads(filtered("$.items[*].id")["result"]) == [1, 2]
    assert filtered("$.items[0].id")["result"] == "1"
    assert filtered("$.nope")["result"] is None
    assert filtered("$[")["error"]["code"] == "invalid_json_path"
    assert filtered("$", "<html>")["error"]["code"] == "body_not_json"
