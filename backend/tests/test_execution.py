from app.modules.execution import service


def run(client, project, url, **extra):
    data = {"project_id": project, "spec": {"url": url}, **extra}
    return client.post("/api/execute", json=data)


def test_history_hides_secret_and_keeps_placeholder(client, project, echo_url):
    variables = [{"key": "t", "value": "s3 cret", "secret": True}]
    data = {"project_id": project, "name": "E", "variables": variables}
    environment = client.post("/api/environments", json=data).json()["id"]
    url = f"{echo_url}/a?token={{{{t}}}}"
    assert run(client, project, url, environment_id=environment).status_code == 200
    listed = client.get(f"/api/projects/{project}/history").json()
    assert listed["total"] == 1
    entry = client.get(f"/api/history/{listed['items'][0]['id']}")
    assert entry.json()["url"].endswith("token=***")
    assert entry.json()["spec"]["url"] == url
    assert "s3" not in entry.text


def test_history_records_network_failure(client, project):
    assert run(client, project, "http://127.0.0.1:1").json()["error"]["code"] == "connect_failed"
    [entry] = client.get(f"/api/projects/{project}/history").json()["items"]
    assert (entry["status_code"], entry["error_code"]) == (None, "connect_failed")


def test_unknown_variable_is_a_client_error(client, project):
    response = run(client, project, "{{base}}/x")
    assert response.status_code == 422
    assert response.json()["error"]["details"] == {"names": ["base"]}


def test_history_search_limit_and_clear(client, project, echo_url, monkeypatch):
    monkeypatch.setattr(service, "HISTORY_LIMIT", 2)
    for path in ("one", "two", "a_b"):
        run(client, project, f"{echo_url}/{path}")
    path = f"/api/projects/{project}/history"
    listed = client.get(path).json()
    assert [i["url"].rsplit("/")[-1] for i in listed["items"]] == ["a_b", "two"]
    assert client.get(path, params={"search": "_"}).json()["total"] == 1
    assert client.delete(path).status_code == 204
    assert client.get(path).json() == {"items": [], "total": 0}


def test_large_body_is_not_kept_in_history(client, project, echo_url):
    body = {"mode": "text", "text": "x" * (service.MAX_STORED_BODY + 1)}
    data = {"project_id": project, "spec": {"method": "POST", "url": echo_url, "body": body}}
    client.post("/api/execute", json=data)
    [item] = client.get(f"/api/projects/{project}/history").json()["items"]
    entry = client.get(f"/api/history/{item['id']}").json()
    assert (entry["body_omitted"], entry["spec"]["body"]["text"]) == (True, "")


def test_uploaded_file_is_sent(client, project, echo_url):
    uploaded = client.post("/api/files", files={"file": ("../a.txt", b"payload", "text/plain")})
    assert uploaded.status_code == 201
    body = {"mode": "file", "file_id": uploaded.json()["id"]}
    data = {"project_id": project, "spec": {"method": "POST", "url": echo_url, "body": body}}
    assert '"body": "payload"' in client.post("/api/execute", json=data).json()["body"]
    body["file_id"] = "gone"
    assert client.post("/api/execute", json=data).json()["error"]["code"] == "file_missing"
