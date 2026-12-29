from app.modules.backup.service import _hidden


def test_only_references_survive():
    assert _hidden("{{token}}") == "{{token}}"
    assert _hidden("Bearer {{token}}") == "Bearer {{token}}"
    assert _hidden("{{a}}secret{{b}}") == ""
    assert _hidden("Bearer abc") == ""


def make_project(client):
    project = client.post("/api/projects", json={"name": "Shop"}).json()["id"]
    collection = client.post(
        "/api/collections", json={"project_id": project, "name": "Orders: all"}
    ).json()["id"]
    spec = {
        "method": "POST",
        "url": "{{base}}/orders",
        "body": {"mode": "json", "text": '{\n  "a": 1\n}'},
        "auth": {"type": "bearer", "token": "literal-token"},
        "headers": [{"key": "X-Api-Key", "value": "literal-key"}],
    }
    request = client.post(
        "/api/requests", json={"collection_id": collection, "name": "Создать", "spec": spec}
    ).json()
    variables = [{"key": "password", "value": "hunter2", "secret": True}]
    client.post(
        "/api/environments", json={"project_id": project, "name": "Local", "variables": variables}
    )
    return project, collection, request


def export(client, project, path):
    return client.post("/api/folder/export", json={"project_id": project, "path": str(path)})


def test_export_writes_readable_files_without_secrets(client, tmp_path):
    project, _, request = make_project(client)
    assert export(client, project, tmp_path).json()["written"] == 4
    root = tmp_path / "apiforge"
    text = (root / "collections/orders-all/создать.yaml").read_text(encoding="utf-8")
    assert request["id"] in text and "text: |-" in text
    everything = "".join(p.read_text(encoding="utf-8") for p in root.rglob("*.yaml"))
    for secret in ("literal-token", "literal-key", "hunter2"):
        assert secret not in everything


def test_export_removes_only_its_own_files(client, tmp_path):
    project, _, request = make_project(client)
    export(client, project, tmp_path)
    own = tmp_path / "apiforge/collections/orders-all/notes.yaml"
    own.write_text("mine: 1\n")
    client.delete(f"/api/requests/{request['id']}")
    assert export(client, project, tmp_path).json()["removed"] == 1
    assert own.read_text() == "mine: 1\n"


def test_import_updates_keeps_secrets_and_prunes_on_request(client, tmp_path):
    project, collection, request = make_project(client)
    export(client, project, tmp_path)
    path = tmp_path / "apiforge/collections/orders-all/создать.yaml"
    path.write_text(path.read_text(encoding="utf-8").replace("/orders", "/v2"), encoding="utf-8")
    spec = {"url": "http://localhost/extra"}
    client.post("/api/requests", json={"collection_id": collection, "name": "Extra", "spec": spec})

    body = {"path": str(tmp_path)}
    result = client.post("/api/folder/import", json=body).json()
    assert (result["changed"], result["kept"], result["removed"]) == (1, 1, 0)
    saved = client.get(f"/api/projects/{project}/collections").json()[0]["requests"]
    assert len(saved) == 2
    changed = client.get(f"/api/requests/{request['id']}").json()
    assert changed["spec"]["url"] == "{{base}}/v2"
    assert changed["spec"]["auth"]["token"] == "literal-token"

    result = client.post("/api/folder/import", json=body | {"prune": True}).json()
    assert result["removed"] == 1


def test_import_into_an_empty_program(client, tmp_path):
    project, _, _ = make_project(client)
    export(client, project, tmp_path)
    client.delete(f"/api/projects/{project}")
    result = client.post("/api/folder/import", json={"path": str(tmp_path)}).json()
    assert result["project"]["id"] == project
    assert len(client.get(f"/api/environments?project_id={project}").json()) == 1


def test_bad_folders_are_reported(client, tmp_path):
    project, _, _ = make_project(client)
    assert client.post("/api/folder/import", json={"path": str(tmp_path)}).status_code == 422
    assert export(client, project, "relative").status_code == 422
    export(client, project, tmp_path)
    other = client.post("/api/projects", json={"name": "Other"}).json()["id"]
    assert export(client, other, tmp_path).status_code == 409
    broken = tmp_path / "apiforge/environments/local.yaml"
    broken.write_text("a: [", encoding="utf-8")
    response = client.post("/api/folder/import", json={"path": str(tmp_path)})
    assert "environments/local.yaml" in response.text
