import io
import json
import zipfile

import pytest


def restore(client, content):
    return client.post("/api/backup/restore", files={"file": ("b.zip", content)})


@pytest.fixture
def filled(client, project, collection, add_request):
    uploaded = client.post("/api/files", files={"file": ("a.txt", b"payload", "text/plain")})
    body = {"mode": "file", "file_id": uploaded.json()["id"], "file_name": "a.txt"}
    add_request("Файл", method="POST", url="{{base}}", body=body, auth={"type": "inherit"})
    changes = {"auth": {"type": "bearer", "token": "{{t}}"}, "color": "teal", "icon": "cart"}
    assert client.patch(f"/api/collections/{collection}", json=changes).status_code == 200
    variables = [
        {"key": "base", "value": "http://x"},
        {"key": "t", "value": "s3cret", "secret": True},
    ]
    data = {"project_id": project, "name": "E", "variables": variables}
    client.post("/api/environments", json=data)
    return project


def test_backup_and_restore_make_an_equal_project(client, filled, echo_url):
    archive = client.get("/api/backup", params={"project_id": filled, "secrets": True})
    assert archive.headers["content-type"] == "application/zip"
    [restored] = restore(client, archive.content).json()
    assert restored["name"] == "Магазин (2)"
    assert restored["id"] != filled
    [collection] = client.get(f"/api/projects/{restored['id']}/collections").json()
    assert (collection["color"], collection["icon"], collection["auth"]["token"]) == (
        "teal",
        "cart",
        "{{t}}",
    )
    [environment] = client.get(f"/api/projects/{restored['id']}/environments").json()
    assert [item["has_value"] for item in environment["variables"]] == [True, True]
    spec = client.get(f"/api/requests/{collection['requests'][0]['id']}").json()["spec"]
    spec["url"] = echo_url
    data = {
        "project_id": restored["id"],
        "environment_id": environment["id"],
        "collection_id": collection["id"],
        "spec": spec,
    }
    echo = json.loads(client.post("/api/execute", json=data).json()["body"])
    assert (echo["body"], echo["headers"]["authorization"]) == ("payload", "Bearer s3cret")


def test_secrets_are_left_out_by_default(client, filled):
    content = client.get("/api/backup").content
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        text = archive.read("backup.json").decode()
    assert "s3cret" not in text
    assert json.loads(text)["secrets_included"] is False
    [restored] = restore(client, content).json()
    [environment] = client.get(f"/api/projects/{restored['id']}/environments").json()
    assert [item["has_value"] for item in environment["variables"]] == [True, False]


def archive_with(entries):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, text in entries.items():
            archive.writestr(name, text)
    return buffer.getvalue()


def manifest(**changes):
    data = {"format": "apiforge-backup", "version": 1, "created_at": "2026-12-25T00:00:00Z"}
    return json.dumps({**data, "secrets_included": False, "projects": [], **changes})


@pytest.mark.parametrize(
    "content",
    [
        b"not a zip",
        archive_with({"other.json": "{}"}),
        archive_with({"backup.json": "{"}),
        archive_with({"backup.json": manifest(version=2)}),
        archive_with(
            {
                "backup.json": manifest(
                    projects=[{"name": "P"}],
                    files=[{"id": "../../evil", "name": "x", "content_type": "x"}],
                )
            }
        ),
        archive_with(
            {
                "backup.json": manifest(
                    projects=[{"name": "P"}],
                    files=[{"id": "a" * 32, "name": "x", "content_type": "x"}],
                )
            }
        ),
    ],
)
def test_broken_backup_changes_nothing(client, project, settings, content):
    assert restore(client, content).json()["error"]["code"] == "invalid_backup"
    assert len(client.get("/api/projects").json()) == 1
    assert not settings.files_dir.exists() or not list(settings.files_dir.iterdir())
