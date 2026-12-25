import sqlite3

from fastapi.testclient import TestClient

from app.main import create_app


def names(client, project):
    return {
        item["name"]: [request["name"] for request in item["requests"]]
        for item in client.get(f"/api/projects/{project}/collections").json()
    }


def test_default_project_is_created_once(client):
    first = client.post("/api/projects/default", json={"name": "Мой проект"}).json()
    again = client.post("/api/projects/default", json={"name": "Другой"}).json()
    assert first == again == {"id": first["id"], "name": "Мой проект"}


def test_moves_requests_within_and_between_collections(client, project, collection, add_request):
    first, second, third = (add_request(name)["id"] for name in "abc")
    other = client.post("/api/collections", json={"project_id": project, "name": "B"}).json()["id"]
    assert client.patch(f"/api/requests/{third}", json={"position": 0}).status_code == 200
    assert names(client, project)["Заказы"] == ["c", "a", "b"]
    move = {"collection_id": other, "position": 5}
    client.patch(f"/api/requests/{first}", json=move)
    client.patch(f"/api/requests/{second}", json={**move, "position": 0})
    assert names(client, project) == {"Заказы": ["c"], "B": ["b", "a"]}


def test_reorders_and_copies_collections(client, project, collection, add_request):
    add_request("a", url="http://x")
    path = f"/api/collections/{collection}"
    client.patch(path, json={"color": "blue"})
    assert client.patch(path, json={"color": "beige"}).status_code == 422
    copy = client.post(f"{path}/duplicate", json={"name": "Копия"}).json()
    assert (copy["color"], copy["requests"][0]["name"]) == ("blue", "a")
    order = f"/api/projects/{project}/collection-order"
    ids = {"collection_ids": [copy["id"], collection]}
    assert client.put(order, json=ids).status_code == 204
    assert list(names(client, project)) == ["Копия", "Заказы"]
    answer = client.put(order, json={"collection_ids": [collection]})
    assert answer.json()["error"]["code"] == "order_mismatch"


def test_renames_a_variable_everywhere(client, project, collection, add_request):
    request = add_request("a", url="{{ old }}/x", headers=[{"key": "H", "value": "{{older}}"}])
    client.patch(
        f"/api/collections/{collection}", json={"auth": {"type": "bearer", "token": "{{old}}"}}
    )
    variables = [
        {"key": "old", "value": "s", "secret": True},
        {"key": "full", "value": "{{old}}/v1"},
    ]
    data = {"project_id": project, "name": "E", "variables": variables}
    environment = client.post("/api/environments", json=data).json()["id"]
    copy = client.post(f"/api/environments/{environment}/duplicate", json={"name": "F"}).json()
    assert [item["has_value"] for item in copy["variables"]] == [True, True]
    path = f"/api/projects/{project}/variables/rename"
    conflict = client.post(path, json={"old_key": "old", "new_key": "full"}).json()
    assert conflict["error"]["code"] == "duplicate_variable"
    renamed = client.post(path, json={"old_key": "old", "new_key": "host"}).json()
    assert renamed == {"environments": 2, "requests": 1}
    spec = client.get(f"/api/requests/{request['id']}").json()["spec"]
    assert (spec["url"], spec["headers"][0]["value"]) == ("{{host}}/x", "{{older}}")
    [saved] = client.get(f"/api/projects/{project}/collections").json()
    assert saved["auth"]["token"] == "{{host}}"
    for item in client.get(f"/api/projects/{project}/environments").json():
        assert [i["key"] for i in item["variables"]] == ["host", "full"]
        assert item["variables"][1]["value"] == "{{host}}/v1"


def test_opens_a_database_of_the_first_version(settings):
    settings.data_dir.mkdir(parents=True)
    with sqlite3.connect(settings.data_dir / "apiforge.db") as database:
        database.executescript(
            """
            CREATE TABLE projects (id VARCHAR(32) PRIMARY KEY, name VARCHAR(200) NOT NULL,
                created_at DATETIME NOT NULL);
            CREATE TABLE collections (id VARCHAR(32) PRIMARY KEY, project_id VARCHAR(32) NOT NULL,
                name VARCHAR(200) NOT NULL, position INTEGER NOT NULL);
            INSERT INTO projects VALUES ('p', 'P', '2026-01-01 00:00:00');
            INSERT INTO collections VALUES ('c', 'p', 'C', 0);
            """
        )
    database.close()
    for _ in range(2):
        headers = {"X-APIForge-Token": settings.token}
        app = create_app(settings)
        with TestClient(app, base_url="http://127.0.0.1", headers=headers) as client:
            [collection] = client.get("/api/projects/p/collections").json()
            assert (collection["name"], collection["auth"], collection["color"]) == (
                "C",
                None,
                None,
            )
