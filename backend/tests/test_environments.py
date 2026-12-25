import pytest


@pytest.fixture
def environment(client, project):
    variables = [
        {"key": "base", "value": "http://x"},
        {"key": "token", "value": "s3cret", "secret": True},
    ]
    data = {"project_id": project, "name": "Тест", "variables": variables}
    return client.post("/api/environments", json=data).json()


def update(client, environment, *variables):
    path = f"/api/environments/{environment['id']}"
    return client.patch(path, json={"variables": list(variables)})


def test_secret_is_never_returned(client, project, environment):
    listed = client.get(f"/api/projects/{project}/environments")
    assert "s3cret" not in listed.text
    secret = listed.json()[0]["variables"][1]
    assert secret["value"] is None
    assert secret["has_value"] is True


def test_saving_without_value_keeps_the_secret(client, project, environment, echo_url):
    secret = environment["variables"][1]
    response = update(client, environment, {"id": secret["id"], "key": "renamed", "secret": True})
    assert response.json()["variables"][0]["has_value"] is True
    spec = {"url": f"{echo_url}/x", "auth": {"type": "bearer", "token": "{{renamed}}"}}
    data = {"project_id": project, "environment_id": environment["id"], "spec": spec}
    assert "Bearer s3cret" in client.post("/api/execute", json=data).json()["body"]


def test_secret_cannot_be_revealed_by_clearing_the_flag(client, environment):
    secret = environment["variables"][1]
    response = update(client, environment, {"id": secret["id"], "key": "token", "secret": False})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "secret_value_required"


def test_duplicate_active_names_are_rejected(client, environment):
    row = {"key": "a", "value": "1"}
    assert update(client, environment, row, row).status_code == 422
    assert update(client, environment, row, row | {"enabled": False}).status_code == 200


def test_rename_and_delete(client, project, environment):
    path = f"/api/environments/{environment['id']}"
    assert client.patch(path, json={"name": "Прод"}).json()["name"] == "Прод"
    assert client.delete(path).status_code == 204
    assert client.get(f"/api/projects/{project}/environments").json() == []


def test_environment_of_another_project_is_rejected(client, environment):
    other = client.post("/api/projects", json={"name": "Другой"}).json()["id"]
    data = {"project_id": other, "environment_id": environment["id"], "spec": {"url": "x"}}
    assert client.post("/api/execute", json=data).status_code == 409
