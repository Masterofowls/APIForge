import os
import subprocess
import sys

import pytest

from app import cli
from app.core.command import write_command


@pytest.fixture
def forge(client, echo_url, capsys):
    """Runs a command against the test backend and returns (code, stdout, stderr)."""
    project = client.post("/api/projects", json={"name": "Shop"}).json()
    collection = client.post(
        "/api/collections", json={"project_id": project["id"], "name": "Orders"}
    ).json()
    client.post(
        "/api/requests",
        json={
            "collection_id": collection["id"],
            "name": "List",
            "spec": {"method": "GET", "url": f"{echo_url}/orders"},
        },
    )
    client.post(
        "/api/environments",
        json={"project_id": project["id"], "name": "Local", "variables": []},
    )

    def run(*argv):
        code = cli.main(list(argv), client)
        out = capsys.readouterr()
        return code, out.out, out.err

    return run


def test_names_checks_and_why_they_failed(forge, client, echo_url):
    checks = "pm.test('fine', () => {}); pm.test('broken', () => pm.expect(1).to.equal(2))"
    spec = {
        "url": echo_url,
        "scripts": {"post": checks},
        "assertions": [{"type": "status", "expected": "201"}],
    }
    project = client.get("/api/projects").json()[0]["id"]
    found = client.get(f"/api/projects/{project}/collections").json()[0]["id"]
    client.post("/api/requests", json={"collection_id": found, "name": "Checked", "spec": spec})
    code, _, err = forge("send", "Checked")
    assert code == 1
    assert "ok   fine" in err
    assert "FAIL broken (expected 1 to equal 2)" in err
    assert "FAIL status equals 201 (got 200)" in err


def test_lists_projects_requests_and_environments(forge):
    assert forge("projects")[1] == "Shop\n"
    assert forge("list")[1] == "GET     Orders/List\n"
    assert forge("envs", "-p", "shop")[1] == "Local\n"


def test_sends_a_saved_request_by_name(forge):
    code, out, err = forge("send", "List", "-e", "Local")
    assert code == 0
    assert '"path": "/orders"' in out
    assert err.startswith("200 OK")


def test_sends_a_written_request_and_fails_on_a_bad_status(forge, echo_url):
    code, out, _ = forge(
        "request", "post", f"{echo_url}/echo", "-H", "X-A: 1", "-d", "{}", "--body-only"
    )
    assert code == 0 and '"method": "POST"' in out
    assert forge("request", "GET", f"{echo_url}/missing")[0] == 0
    assert forge("request", "GET", f"{echo_url}/missing", "--fail")[0] == 1


def test_runs_a_collection_with_data(forge, tmp_path):
    data = tmp_path / "rows.csv"
    data.write_text("id\n1\n2\n", encoding="utf-8")
    code, out, _ = forge("run", "Orders", "--data", str(data))
    assert code == 0
    assert "#2 List" in out
    assert "passed: 2 passed, 0 failed" in out


@pytest.mark.parametrize(
    ("argv", "message"),
    [
        (("send", "Nothing"), "No request named"),
        (("run", "Orders", "--data", "no-such-file.csv"), "Cannot read"),
        (("request", "GET", "http://x", "-H", "bad"), "A header is written"),
        (("envs", "-p", "Other"), "No project named"),
    ],
)
def test_explains_what_is_wrong(forge, argv, message):
    code, _, err = forge(*argv)
    assert code == 2
    assert message in err


def test_needs_the_terminal_of_the_app(monkeypatch, capsys):
    monkeypatch.delenv(cli.URL_VARIABLE, raising=False)
    assert cli.main(["projects"]) == 2
    assert "terminal panel" in capsys.readouterr().err


def test_the_written_command_starts_the_client(tmp_path):
    write_command(tmp_path)
    name = "apiforge.cmd" if sys.platform == "win32" else "apiforge"
    environment = {k: v for k, v in os.environ.items() if not k.startswith("APIFORGE_")}
    result = subprocess.run(
        [str(tmp_path / name), "projects"], env=environment, capture_output=True, cwd=tmp_path
    )
    assert result.returncode == 2
    assert b"terminal panel" in result.stderr
