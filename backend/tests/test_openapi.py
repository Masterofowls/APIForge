import json

import pytest

from app.modules.importing.openapi import parse_openapi

OPENAPI = """
openapi: 3.1.0
info: {title: Shop}
servers:
  - url: https://{region}.shop.dev/v1/
    variables: {region: {default: eu}}
security: [{bearer: []}]
paths:
  /orders/{id}:
    parameters:
      - {name: id, in: path, required: true, schema: {type: integer}, example: 7}
    get:
      tags: [Orders]
      summary: Read an order
      parameters:
        - {name: expand, in: query, schema: {type: string, enum: [items, user]}}
        - {name: X-Trace, in: header, required: true, schema: {default: t}}
    put:
      security: []
      requestBody:
        content:
          application/json:
            schema: {$ref: '#/components/schemas/Order'}
  /upload:
    post:
      security: [{key: []}]
      requestBody:
        content:
          multipart/form-data:
            schema:
              properties:
                file: {type: string, format: binary}
                note: {type: string}
components:
  securitySchemes:
    bearer: {type: http, scheme: bearer}
    key: {type: apiKey, in: query, name: k}
  schemas:
    Base: {type: object, properties: {id: {type: integer, readOnly: true}}}
    Order:
      allOf:
        - {$ref: '#/components/schemas/Base'}
        - type: object
          properties:
            at: {type: string, format: date-time}
            tags: {type: array, items: {type: string}}
            parent: {$ref: '#/components/schemas/Order'}
"""


def test_imports_yaml_description(client, project):
    path = f"/api/projects/{project}/import"
    imported = client.post(path, json={"content": OPENAPI}).json()
    assert (imported["collection_name"], imported["requests"]) == ("Shop", 3)
    assert imported["warnings"] == [{"code": "files_skipped", "count": 1}]
    [environment] = client.get(f"/api/projects/{project}/environments").json()
    variables = {item["key"]: (item["value"], item["secret"]) for item in environment["variables"]}
    assert variables == {
        "base_url": ("https://eu.shop.dev/v1", False),
        "token": (None, True),
        "api_key": (None, True),
    }
    [collection] = client.get(f"/api/projects/{project}/collections").json()
    assert (collection["auth"]["type"], collection["auth"]["token"]) == ("bearer", "{{token}}")
    read, update, upload = (
        client.get(f"/api/requests/{item['id']}").json() for item in collection["requests"]
    )
    assert read["name"] == "Orders / Read an order"
    assert read["spec"]["url"] == "{{base_url}}/orders/:id"
    assert read["spec"]["path_params"] == [{"key": "id", "value": "7", "enabled": True}]
    assert read["spec"]["params"] == [{"key": "expand", "value": "items", "enabled": False}]
    assert read["spec"]["headers"] == [{"key": "X-Trace", "value": "t", "enabled": True}]
    assert read["spec"]["auth"]["type"] == "inherit"
    assert update["name"] == "PUT /orders/{id}"
    assert update["spec"]["auth"]["type"] == "none"
    body = json.loads(update["spec"]["body"]["text"])
    assert (body["at"], body["tags"]) == ("2026-01-01T00:00:00Z", ["string"])
    assert "id" not in body
    assert upload["spec"]["auth"]["placement"] == "query"
    assert [item["type"] for item in upload["spec"]["body"]["fields"]] == ["file", "text"]


def test_imports_swagger_2():
    document = {
        "swagger": "2.0",
        "info": {"title": "Old"},
        "host": "old.dev",
        "basePath": "/api",
        "schemes": ["http"],
        "securityDefinitions": {"b": {"type": "basic"}},
        "security": [{"b": []}],
        "paths": {
            "/a": {
                "post": {
                    "parameters": [
                        {"name": "x", "in": "body", "schema": {"example": {"a": 1}}},
                    ]
                }
            },
            "/f": {
                "post": {
                    "parameters": [
                        {"name": "n", "in": "formData", "type": "string", "default": "1"}
                    ]
                }
            },
        },
    }
    result = parse_openapi(document)
    assert result.variables["base_url"]["value"] == "http://old.dev/api"
    assert result.auth["type"] == "basic"
    [(_, first), (_, second)] = result.requests
    assert json.loads(first.body.text) == {"a": 1}
    assert (second.body.mode, second.body.fields[0].value) == ("form", "1")


def test_relative_server_takes_the_address_of_the_file():
    document = {"openapi": "3.0.0", "servers": [{"url": "/v2"}], "paths": {}}
    result = parse_openapi(document, "http://127.0.0.1:8000/openapi.json")
    assert result.variables["base_url"]["value"] == "http://127.0.0.1:8000/v2"


def test_broken_parts_do_not_stop_the_import():
    document = {
        "openapi": "3.0.0",
        "info": [],
        "security": "x",
        "paths": {
            "/a": {"get": {"parameters": [None, {"$ref": "#/nope"}], "tags": 1}, "post": 5},
            "/b": None,
            "/c": {"get": {"requestBody": {"content": {"application/json": None}}}},
        },
    }
    assert len(parse_openapi(document).requests) == 2


@pytest.mark.parametrize("content", ["<html>", "a: [", "- 1", "openapi: 3.0.0", '{"a": 1}'])
def test_rejects_other_text(client, project, content):
    answer = client.post(f"/api/projects/{project}/import", json={"content": content})
    assert answer.json()["error"]["code"] == "unsupported_import"


def test_import_by_link_reports_failures(client, project, echo_url):
    path = f"/api/projects/{project}/import"
    for url in ("file:///etc/passwd", f"{echo_url}/missing", "http://127.0.0.1:1/x"):
        answer = client.post(path, json={"url": url}).json()
        assert answer["error"]["code"] == "import_download_failed"
    # The page answers, but it is not a description.
    answer = client.post(path, json={"url": echo_url}).json()
    assert answer["error"]["code"] == "unsupported_import"
    assert client.post(path, json={}).status_code == 422


def test_preview_lists_requests_without_importing(client, project):
    content = """
openapi: 3.0.0
info: {title: Shop, version: "1"}
paths:
  /orders:
    get: {summary: List orders, responses: {}}
"""
    url = f"/api/projects/{project}/import/preview"
    preview = client.post(url, json={"content": content}).json()
    assert preview["kind"] == "collection"
    assert preview["name"] == "Shop"
    assert [item["method"] for item in preview["requests"]] == ["GET"]
    assert client.get(f"/api/projects/{project}/collections").json() == []
    assert client.post(url, json={"content": "plain text"}).status_code == 422
