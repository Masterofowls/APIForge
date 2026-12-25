def test_deleting_project_removes_everything_inside(client, project, collection, add_request):
    request = add_request("Список", url="http://x")
    assert client.delete(f"/api/projects/{project}").status_code == 204
    assert client.get(f"/api/requests/{request['id']}").status_code == 404
    assert client.get(f"/api/projects/{project}/collections").status_code == 404


def test_request_keeps_its_spec(client, add_request):
    created = add_request("Создать", method="post", url="{{base}}/orders", body={"mode": "json"})
    loaded = client.get(f"/api/requests/{created['id']}").json()
    assert loaded["method"] == loaded["spec"]["method"] == "POST"
    assert loaded["spec"]["url"] == "{{base}}/orders"


def test_renames_and_updates(client, project, collection, add_request):
    request = add_request("A", url="http://x")
    assert client.patch(f"/api/projects/{project}", json={"name": " Новый "}).json()["name"] == (
        "Новый"
    )
    client.patch(f"/api/collections/{collection}", json={"name": "Счета"})
    spec = {"method": "DELETE", "url": "http://y"}
    client.patch(f"/api/requests/{request['id']}", json={"name": "B", "spec": spec})
    [listed] = client.get(f"/api/projects/{project}/collections").json()
    assert listed["name"] == "Счета"
    assert [(r["name"], r["method"]) for r in listed["requests"]] == [("B", "DELETE")]
    assert [p["name"] for p in client.get("/api/projects").json()] == ["Новый"]


def test_reorders_requests_and_rejects_stale_order(client, project, collection, add_request):
    first, second = add_request("1", url="a")["id"], add_request("2", url="b")["id"]
    path = f"/api/collections/{collection}/order"
    assert client.put(path, json={"request_ids": [second, first]}).status_code == 204
    [listed] = client.get(f"/api/projects/{project}/collections").json()
    assert [r["id"] for r in listed["requests"]] == [second, first]
    assert client.put(path, json={"request_ids": [first]}).status_code == 409


def test_moves_request_only_inside_its_project(client, project, collection, add_request):
    request = add_request("1", url="a")["id"]
    target = client.post("/api/collections", json={"project_id": project, "name": "T"}).json()["id"]
    moved = client.patch(f"/api/requests/{request}", json={"collection_id": target})
    assert moved.json()["collection_id"] == target
    other = client.post("/api/projects", json={"name": "Другой"}).json()["id"]
    foreign = client.post("/api/collections", json={"project_id": other, "name": "F"}).json()["id"]
    response = client.patch(f"/api/requests/{request}", json={"collection_id": foreign})
    assert response.status_code == 409


def test_deletes_collection_and_request(client, project, collection, add_request):
    request = add_request("1", url="a")["id"]
    assert client.delete(f"/api/requests/{request}").status_code == 204
    assert client.delete(f"/api/collections/{collection}").status_code == 204
    assert client.get(f"/api/projects/{project}/collections").json() == []


def test_rejects_blank_name(client):
    assert client.post("/api/projects", json={"name": "   "}).status_code == 422
