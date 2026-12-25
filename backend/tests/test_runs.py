import time

from fastapi.testclient import TestClient

from app.database.models import Run
from app.main import create_app


def start(client, collection):
    return client.post(f"/api/collections/{collection}/runs", json={})


def wait(client, run_id):
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        run = client.get(f"/api/runs/{run_id}").json()
        if run["status"] != "running":
            return run
        time.sleep(0.02)
    raise AssertionError("The run did not finish")


def test_runs_in_order_and_continues_after_failures(
    client, project, collection, add_request, echo_url
):
    checks = [{"type": "json_path", "target": "$.active", "expected": "true"}]
    add_request("Первый", url=f"{echo_url}/1", assertions=checks)
    add_request("Нет переменной", url="{{base}}/2")
    add_request("Нет сервера", url="http://127.0.0.1:1")
    add_request("Последний", url=f"{echo_url}/4")
    run = wait(client, start(client, collection).json()["id"])
    assert (run["status"], run["total"], run["passed"], run["failed"]) == ("failed", 4, 2, 2)
    assert [r["passed"] for r in run["results"]] == [True, False, False, True]
    assert run["results"][1]["error"]["names"] == "base"
    assert run["results"][0]["assertions"][0]["actual"] == "true"
    assert client.get(f"/api/projects/{project}/runs").json()["total"] == 1
    assert client.get(f"/api/projects/{project}/history").json()["items"][0]["source"] == "run"

    dashboard = client.get(f"/api/projects/{project}/dashboard").json()
    assert (dashboard["requests"], dashboard["succeeded"]) == (4, 2)
    assert (dashboard["runs"], dashboard["runs_passed"]) == (1, 0)
    assert len(dashboard["days"]) == 14
    assert (dashboard["days"][-1]["succeeded"], dashboard["days"][-1]["failed"]) == (2, 2)
    assert dashboard["recent_runs"][0]["id"] == run["id"]

    assert client.delete(f"/api/runs/{run['id']}").status_code == 204
    assert client.get(f"/api/runs/{run['id']}").status_code == 404


def test_empty_dashboard(client, project):
    dashboard = client.get(f"/api/projects/{project}/dashboard").json()
    assert (dashboard["requests"], dashboard["average_ms"]) == (0, None)


def test_cancel_stops_before_the_next_request(client, collection, add_request, echo_url):
    for name in "123":
        add_request(name, url=f"{echo_url}/slow")
    run_id = start(client, collection).json()["id"]
    assert client.post(f"/api/runs/{run_id}/cancel").status_code == 202
    run = wait(client, run_id)
    assert run["status"] == "cancelled"
    assert len(run["results"]) < 3


def test_deleting_a_running_run(client, collection, add_request, echo_url):
    add_request("1", url=f"{echo_url}/slow")
    run_id = start(client, collection).json()["id"]
    assert client.delete(f"/api/runs/{run_id}").status_code == 204
    time.sleep(0.6)
    assert client.get(f"/api/runs/{run_id}").status_code == 404


def test_empty_collection_cannot_run(client, collection):
    assert start(client, collection).json()["error"]["code"] == "empty_collection"


def test_unfinished_run_is_marked_after_restart(client, settings, project):
    with client.app.state.session_factory() as session:
        session.add(Run(id="r1", project_id=project, collection_name="C", total=1))
        session.commit()
    with TestClient(create_app(settings), base_url="http://127.0.0.1", headers=client.headers) as c:
        assert c.get("/api/runs/r1").json()["status"] == "interrupted"
