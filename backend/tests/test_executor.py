import base64
import json

import pytest

from app.core.errors import AppError
from app.engine.executor import LocalFile, execute
from app.engine.spec import RequestSpec
from app.engine.variables import Variables


def send(url, variables=None, find_file=None, **spec):
    request = RequestSpec.model_validate({"url": url, **spec})
    return execute(request, variables or Variables({}), find_file)


def echoed(result):
    assert result.error is None
    return json.loads(result.body)


def test_params_extend_the_query_and_disabled_rows_are_skipped(echo_url):
    rows = [
        {"key": "q", "value": "a b&c"},
        {"key": "q", "value": "второй"},
        {"key": "off", "value": "{{unknown}}", "enabled": False},
        {"key": "", "value": "blank"},
    ]
    echo = echoed(send(f"{echo_url}/s?page=1#part", params=rows, headers=rows[2:]))
    expected = "/s?page=1&q=a%20b%26c&q=%D0%B2%D1%82%D0%BE%D1%80%D0%BE%D0%B9"
    assert echo["path"] == expected
    assert "off" not in echo["headers"]


def test_scheme_is_optional(echo_url):
    assert echoed(send(echo_url.removeprefix("http://") + "/a"))["path"] == "/a"


@pytest.mark.parametrize(
    ("auth", "header", "value"),
    [
        ({"type": "bearer", "token": "{{t}}"}, "authorization", "Bearer abc"),
        ({"type": "bearer", "token": " {{t}}\n"}, "authorization", "Bearer abc"),
        ({"type": "bearer", "token": ""}, "authorization", "Bearer"),
        (
            {"type": "basic", "username": "u", "password": "п"},
            "authorization",
            "Basic " + base64.b64encode("u:п".encode()).decode(),
        ),
        ({"type": "api_key", "key": "X-Key", "value": "{{t}}"}, "x-key", "abc"),
    ],
)
def test_auth_headers(echo_url, auth, header, value):
    echo = echoed(send(echo_url, Variables({"t": "abc"}), auth=auth))
    assert echo["headers"][header] == value


def test_api_key_in_query(echo_url):
    auth = {"type": "api_key", "key": "k", "value": "v", "placement": "query"}
    assert echoed(send(f"{echo_url}/a", auth=auth))["path"] == "/a?k=v"


@pytest.mark.parametrize(
    ("body", "content_type", "sent"),
    [
        ({"mode": "json", "text": '{"a":"{{v}}"}'}, "application/json", '{"a":"1"}'),
        ({"mode": "text", "text": "Привет"}, "text/plain; charset=utf-8", "Привет"),
        (
            {"mode": "form", "fields": [{"key": "a", "value": "1 2"}]},
            "application/x-www-form-urlencoded",
            "a=1+2",
        ),
    ],
)
def test_bodies(echo_url, body, content_type, sent):
    echo = echoed(send(echo_url, Variables({"v": "1"}), method="POST", body=body))
    assert (echo["headers"]["content-type"], echo["body"]) == (content_type, sent)


def test_explicit_content_type_wins(echo_url):
    headers = [{"key": "content-type", "value": "application/vnd.api+json"}]
    body = {"mode": "json", "text": "{}"}
    echo = echoed(send(echo_url, method="POST", headers=headers, body=body))
    assert echo["headers"]["content-type"] == "application/vnd.api+json"


def test_files(echo_url, tmp_path):
    path = tmp_path / "stored"
    path.write_bytes(b"file-content")

    def find(file_id):
        assert file_id == "f1"
        return LocalFile(path, "отчёт.txt", "text/plain")

    fields = [{"key": "note", "value": "n"}, {"key": "doc", "type": "file", "file_id": "f1"}]
    headers = [{"key": "Content-Type", "value": "multipart/form-data"}]
    body = {"mode": "multipart", "fields": fields}
    echo = echoed(send(echo_url, find_file=find, method="POST", body=body, headers=headers))
    assert "boundary=" in echo["headers"]["content-type"]
    assert "file-content" in echo["body"]
    assert 'name="note"' in echo["body"]

    body = {"mode": "file", "file_id": "f1"}
    echo = echoed(send(echo_url, find_file=find, method="PUT", body=body))
    assert (echo["body"], echo["headers"]["content-type"]) == ("file-content", "text/plain")


def test_unknown_variable_stops_before_sending(echo_server, echo_url):
    with pytest.raises(AppError) as caught:
        send(f"{echo_url}/{{{{id}}}}", assertions=[{"expected": "{{code}}"}])
    assert caught.value.details["names"] == ["code", "id"]
    assert echo_server.seen == []


@pytest.mark.parametrize(
    ("url", "options", "code"),
    [
        ("http://127.0.0.1:1/", {"timeout_ms": 5000}, "connect_failed"),
        ("", {}, "invalid_url"),
        ("ftp://x/", {}, "invalid_url"),
        ("http://x:port/", {}, "invalid_url"),
    ],
)
def test_network_errors(url, options, code):
    result = send(url, options=options)
    assert result.error["code"] == code
    assert result.passed is False


def test_timeout(echo_url):
    result = send(f"{echo_url}/slow", options={"timeout_ms": 100})
    assert result.error["code"] == "timeout"
    assert result.duration_ms > 0


def test_header_with_line_break_is_rejected(echo_url):
    result = send(echo_url, headers=[{"key": "X-A", "value": "1\r\nX-B: 2"}])
    assert result.error["code"] == "invalid_request"


def test_empty_and_binary_bodies(echo_url):
    empty = send(f"{echo_url}/empty")
    assert (empty.body, empty.size, empty.passed) == ("", 0, True)
    binary = send(f"{echo_url}/binary")
    assert binary.body_encoding == "base64"
    assert base64.b64decode(binary.body) == b"\x89PNG\xff\xfe"


def test_huge_and_endless_bodies_are_cut(echo_url):
    huge = send(f"{echo_url}/huge")
    assert (huge.truncated, huge.size) == ("size", 5 * 1024 * 1024)
    endless = send(f"{echo_url}/endless", options={"timeout_ms": 200})
    assert endless.truncated == "timeout"
    assert endless.body.startswith("data: tick")
    assert endless.duration_ms < 1500


def test_result_without_assertions_depends_on_status(echo_url):
    assert send(f"{echo_url}/missing").passed is False
    checks = [{"type": "status", "expected": "404"}]
    assert send(f"{echo_url}/missing", assertions=checks).passed is True


def test_assertion_values_are_masked(echo_url):
    variables = Variables({"t": "s3cret"}, ["s3cret"])
    checks = [
        {"type": "json_path", "target": "$.path", "operator": "contains", "expected": "{{t}}"}
    ]
    [check] = send(f"{echo_url}/{{{{t}}}}", variables, assertions=checks).assertions
    assert (check.passed, check.expected, check.actual) == (True, "***", "/***")
