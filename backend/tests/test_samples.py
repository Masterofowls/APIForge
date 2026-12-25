from dataclasses import replace

import pytest

from app.modules.samples import service as samples

DEAD = replace(samples.SERVICES[0], name="Dead", base_url="http://127.0.0.1:9")


@pytest.fixture
def services(monkeypatch):
    return lambda *items: monkeypatch.setattr(samples, "SERVICES", list(items))


@pytest.fixture
def answering(monkeypatch):
    names = {"Postman Echo", "httpbin"}
    monkeypatch.setattr(samples, "is_available", lambda service: service.name in names)
    return names


def prepare(client, project):
    return client.post(f"/api/projects/{project}/samples")


def variables(client, project):
    [environment] = client.get(f"/api/projects/{project}/environments").json()
    return {item["key"]: item["value"] for item in environment["variables"]}


def test_adds_collection_with_checks_and_hidden_secrets(client, project, answering):
    data = prepare(client, project).json()
    assert data["service"] == "Postman Echo"
    [collection] = client.get(f"/api/projects/{project}/collections").json()
    assert collection["id"] == data["collection_id"]
    assert len(collection["requests"]) == len(samples.sample_requests())
    values = variables(client, project)
    assert values["base_url"] == "https://postman-echo.com"
    assert values["token"] is None


def test_switches_to_httpbin_and_keeps_user_changes(client, project, answering):
    first = prepare(client, project).json()
    [collection] = client.get(f"/api/projects/{project}/collections").json()
    client.delete(f"/api/requests/{collection['requests'][0]['id']}")
    [environment] = client.get(f"/api/projects/{project}/environments").json()
    changed = [
        {"id": item["id"], "key": item["key"], "value": item["value"], "secret": item["secret"]}
        | ({"value": "Пётр"} if item["key"] == "user" else {})
        for item in environment["variables"]
    ]
    path = f"/api/environments/{environment['id']}"
    assert client.patch(path, json={"variables": changed}).status_code == 200

    answering.remove("Postman Echo")
    second = prepare(client, project).json()
    assert second == first | {"service": "httpbin"}
    values = variables(client, project)
    assert (values["base_url"], values["user"]) == ("https://httpbin.org", "Пётр")
    [collection] = client.get(f"/api/projects/{project}/collections").json()
    assert len(collection["requests"]) == len(samples.sample_requests()) - 1


def test_adds_nothing_when_no_service_answers(client, project, services):
    services(DEAD)
    response = prepare(client, project)
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "samples_unavailable"
    assert client.get(f"/api/projects/{project}/collections").json() == []


def test_a_page_that_is_not_an_echo_service_is_rejected(echo_url):
    assert not samples.is_available(replace(DEAD, base_url=echo_url))
