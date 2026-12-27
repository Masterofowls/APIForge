import json

from app.engine.spec import RequestSpec
from app.modules.postman.converter import build_collection, parse_collection

COLLECTION = {
    "info": {"name": "Магазин", "schema": "v2.1"},
    "variable": [{"key": "base", "value": "https://x.dev"}],
    "event": [{"listen": "test"}],
    "auth": {"type": "bearer", "bearer": [{"key": "token", "value": "{{t}}"}]},
    "item": [
        {
            "name": "Заказы",
            "item": [
                {
                    "name": "Создать",
                    "event": [{"listen": "test"}],
                    "request": {
                        "method": "POST",
                        "header": [{"key": "X-Off", "value": "1", "disabled": True}],
                        "url": {
                            "raw": "{{base}}/orders/:id?a=1",
                            "query": [{"key": "a", "value": "1"}, {"key": "b", "disabled": True}],
                            "variable": [{"key": "id", "value": "7"}],
                        },
                        "body": {
                            "mode": "raw",
                            "raw": "{}",
                            "options": {"raw": {"language": "json"}},
                        },
                    },
                }
            ],
        },
        {
            "name": "Файл",
            "request": {
                "method": "POST",
                "auth": {"type": "noauth"},
                "url": "{{base}}/upload",
                "body": {"mode": "formdata", "formdata": [{"key": "f", "type": "file"}]},
            },
        },
        {
            "name": "GraphQL",
            "request": {
                "auth": {"type": "oauth2"},
                "url": "{{base}}/graphql",
                "body": {"mode": "graphql", "graphql": {}},
            },
        },
    ],
}


def as_file(document):
    return {"content": json.dumps(document)}


def test_parses_folders_auth_and_warnings():
    result = parse_collection({"collection": COLLECTION})
    names = [name for name, _ in result.requests]
    assert names == ["Создать", "Файл", "GraphQL"]
    assert (result.folders, result.folder_of) == (["Заказы"], {0: "Заказы"})
    create = result.requests[0][1]
    assert create.url == "{{base}}/orders/:id"
    assert [(p.key, p.value) for p in create.path_params] == [("id", "7")]
    assert [(p.key, p.enabled) for p in create.params] == [("a", True), ("b", False)]
    assert create.auth.type == "inherit"
    assert (result.auth["type"], result.auth["token"]) == ("bearer", "{{t}}")
    assert create.body.mode == "json"
    assert result.requests[1][1].auth.type == "none"
    assert result.variables == [
        {"key": "base", "value": "https://x.dev", "secret": False, "enabled": True}
    ]
    assert result.warnings == {
        "scripts_skipped": 1,
        "files_skipped": 1,
        "bodies_skipped": 1,
    }


def test_export_and_import_keep_the_request():
    auth_kinds = [
        {},
        {"type": "inherit"},
        {"type": "bearer", "token": "t"},
        {"type": "basic", "username": "u", "password": "p"},
        {"type": "api_key", "key": "k", "value": "v", "placement": "query"},
    ]
    bodies = [
        {},
        {"mode": "graphql", "text": "{ a }", "variables": '{"id": {{id}}}'},
        {"mode": "json", "text": '{"a": 1}'},
        {"mode": "text", "text": "x"},
        {"mode": "form", "fields": [{"key": "a", "value": "1", "enabled": False}]},
    ]
    specs = [
        RequestSpec.model_validate(
            {
                "method": "POST",
                "url": "{{base}}/a/:id",
                "path_params": [{"key": "id", "value": "1"}],
                "params": [
                    {"key": "q", "value": "1"},
                    {"key": "z", "value": "2", "enabled": False},
                ],
                "headers": [{"key": "H", "value": "1"}],
                "auth": auth,
                "body": body,
            }
        )
        for auth, body in zip(auth_kinds, bodies, strict=True)
    ]
    exported = build_collection("C", [(str(i), spec) for i, spec in enumerate(specs)])
    result = parse_collection(exported)
    assert [spec for _, spec in result.requests] == specs
    assert not result.warnings


def test_import_and_export_endpoints(client, project):
    imported = client.post(f"/api/projects/{project}/import", json=as_file(COLLECTION)).json()
    assert (imported["requests"], imported["environment_name"]) == (3, "Магазин")
    assert imported["environment_id"]
    [environment] = client.get(f"/api/projects/{project}/environments").json()
    assert environment["variables"][0]["value"] == "https://x.dev"
    path = f"/api/collections/{imported['collection_id']}/export/postman"
    exported = client.get(path).json()
    assert exported["item"][0]["name"] == "Заказы"
    assert exported["item"][0]["item"][0]["name"] == "Создать"


def test_rejects_other_files(client, project):
    path = f"/api/projects/{project}/import"
    for document in ({}, {"info": {}, "item": "x"}, {"openapi": "3.1.0"}):
        assert (
            client.post(path, json=as_file(document)).json()["error"]["code"]
            == "unsupported_import"
        )


def test_imports_environment_file_with_secrets(client, project):
    document = {
        "name": "Stage",
        "values": [
            {"key": "host", "value": "https://stage.dev", "type": "default", "enabled": True},
            {"key": "host", "value": "https://old.dev", "type": "default", "enabled": False},
            {"key": "token", "value": "hidden", "type": "secret", "enabled": True},
            {"key": "", "value": "", "enabled": True},
        ],
        "_postman_variable_scope": "environment",
    }
    imported = client.post(f"/api/projects/{project}/import", json=as_file(document)).json()
    assert (imported["collection_id"], imported["environment_name"]) == (None, "Stage")
    [environment] = client.get(f"/api/projects/{project}/environments").json()
    variables = [(v["key"], v["value"], v["secret"]) for v in environment["variables"]]
    assert variables == [("host", "https://stage.dev", False), ("token", None, True)]


def test_imports_graphql():
    graphql = {"query": "query($id: ID!) { order(id: $id) { id } }", "variables": '{"id": {{id}}}'}
    request = {"method": "POST", "url": "x", "body": {"mode": "graphql", "graphql": graphql}}
    document = {"info": {"name": "G"}, "item": [{"name": "Q", "request": request}]}
    result = parse_collection(document)
    body = result.requests[0][1].body
    assert (body.mode, body.text, body.variables) == ("graphql", *graphql.values())
    assert not result.warnings


def test_parses_version_2_0():
    document = {
        "info": {
            "name": "Old",
            "schema": "https://schema.getpostman.com/json/collection/v2.0.0/collection.json",
        },
        "item": [
            {
                "name": "R",
                "request": {
                    "method": "GET",
                    "url": "https://x.dev/a?b=1",
                    "auth": {"type": "basic", "basic": {"username": "u", "password": "p"}},
                },
            }
        ],
    }
    spec = parse_collection(document).requests[0][1]
    assert spec.url == "https://x.dev/a?b=1"
    assert (spec.auth.type, spec.auth.username, spec.auth.password) == ("basic", "u", "p")
