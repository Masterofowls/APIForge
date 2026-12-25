import json

import pytest

from app.core.errors import AppError
from app.engine.codegen import GENERATORS, describe
from app.engine.executor import prepare
from app.engine.spec import RequestSpec
from app.engine.variables import Variables
from app.modules.importing.curl import parse_curl


def rows(items):
    return [(item.key, item.value) for item in items]


def test_reads_a_command_copied_from_a_browser():
    spec, files = parse_curl(
        "curl 'https://api.dev/orders?a=1' \\\n"
        "  -H 'accept: */*' \\\n"
        "  -H 'authorization: Bearer abc' \\\n"
        "  -H 'content-type: application/json' \\\n"
        "  -b 'sid=1' \\\n"
        '  --data-raw $\'{"text":"it\\\'s \\u0416"}\' \\\n'
        "  --compressed --insecure"
    )
    assert (spec.method, spec.url, files) == ("POST", "https://api.dev/orders?a=1", 0)
    assert rows(spec.headers) == [("accept", "*/*"), ("Cookie", "sid=1")]
    assert (spec.auth.type, spec.auth.token) == ("bearer", "abc")
    assert spec.body.mode == "json"
    assert json.loads(spec.body.text) == {"text": "it's Ж"}
    assert not spec.options.verify_tls


def test_reads_a_command_copied_for_the_windows_prompt():
    spec, _ = parse_curl(
        'curl ^"https://api.dev/a?x=1^&y=2^" ^\r\n'
        '  -X ^"PATCH^" ^\r\n'
        '  -H ^"content-type: application/json^" ^\r\n'
        '  --data-raw ^"^{^\\^"a^\\^":^\\^"50^%^\\^"^}^"'
    )
    assert (spec.method, spec.url) == ("PATCH", "https://api.dev/a?x=1&y=2")
    assert json.loads(spec.body.text) == {"a": "50%"}


@pytest.mark.parametrize(
    ("command", "method", "url", "mode"),
    [
        ("curl.exe https://a.dev", "GET", "https://a.dev", "none"),
        ("curl -sSL -XDELETE https://a.dev", "DELETE", "https://a.dev", "none"),
        ("curl -I a.dev", "HEAD", "a.dev", "none"),
        ("curl -G a.dev -d q=1 --data-urlencode 'n=a b'", "GET", "a.dev?q=1&n=a%20b", "none"),
        ("curl a.dev -d a=1 -d b=2", "POST", "a.dev", "form"),
        ("curl a.dev -d '{\"a\":1}'", "POST", "a.dev", "json"),
        ("curl a.dev --json '{}'", "POST", "a.dev", "json"),
        ("curl a.dev -H 'Content-Type: text/xml' -d '<a/>'", "POST", "a.dev", "xml"),
        ("curl a.dev -d plain", "POST", "a.dev", "text"),
        ("curl -T f.bin a.dev", "PUT", "a.dev", "file"),
        ("curl --url a.dev -o out.txt", "GET", "a.dev", "none"),
    ],
)
def test_understands_options(command, method, url, mode):
    spec, _ = parse_curl(command)
    assert (spec.method, spec.url, spec.body.mode) == (method, url, mode)


def test_reads_forms_users_and_timeouts():
    spec, files = parse_curl("curl a.dev -F f=@a.txt -F 'n=1' --form-string t=@x -u u:p:q -m 2.5")
    assert files == 1
    assert [(i.key, i.type, i.value) for i in spec.body.fields] == [
        ("f", "file", ""),
        ("n", "text", "1"),
        ("t", "text", "@x"),
    ]
    assert (spec.auth.username, spec.auth.password) == ("u", "p:q")
    assert spec.options.timeout_ms == 2500


@pytest.mark.parametrize(
    "command", ["", "wget a.dev", "curl", "curl 'a", 'curl "a', "curl $'a", "curl a.dev -H"]
)
def test_rejects_broken_commands(command):
    with pytest.raises(AppError) as error:
        parse_curl(command)
    assert error.value.code == "invalid_curl"


def test_generated_curl_reads_back():
    spec = RequestSpec.model_validate(
        {
            "method": "PUT",
            "url": "https://a.dev/x",
            "headers": [{"key": "X-Note", "value": "it's $HOME `x`"}],
            "body": {"mode": "json", "text": '{"a": "b\'c\\n"}'},
            "options": {"verify_tls": False},
        }
    )
    code = describe(prepare(spec, Variables({}), lambda _: None), spec.options, str)
    again, _ = parse_curl(GENERATORS["curl"](code))
    assert again == spec


def test_generated_python_is_valid():
    spec = RequestSpec.model_validate(
        {
            "method": "POST",
            "url": "https://a.dev",
            "body": {"mode": "multipart", "fields": [{"key": "a", "value": "'\"\n"}]},
            "options": {"verify_tls": False, "follow_redirects": False},
        }
    )
    code = describe(prepare(spec, Variables({}), lambda _: None), spec.options, str)
    compile(GENERATORS["python"](code), "request.py", "exec")
    assert "form.append" in GENERATORS["javascript"](code)
    assert "-SkipCertificateCheck" in GENERATORS["powershell"](code)


def test_parse_endpoint(client):
    answer = client.post("/api/curl/parse", json={"command": "curl a.dev -T x"}).json()
    assert (answer["spec"]["url"], answer["files_skipped"]) == ("a.dev", 1)
