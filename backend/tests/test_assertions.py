from dataclasses import dataclass, field

import pytest

from app.engine.assertions import evaluate
from app.engine.spec import Assertion


@dataclass
class FakeResponse:
    status_code: int = 200
    duration_ms: float = 120.5
    headers: list = field(default_factory=lambda: [("Content-Type", "application/json")])
    body: str = '{"ok": true, "n": 1, "name": "Анна", "tags": ["a", "b"], "none": null, "s": "5"}'
    body_encoding: str = "text"
    truncated: str | None = None


@pytest.mark.parametrize(
    ("kind", "target", "operator", "expected", "passed", "problem"),
    [
        ("status", "", "equals", "200", True, None),
        ("status", "", "not_equals", "200", False, None),
        ("status", "", "less_than", "300", True, None),
        ("response_time", "", "less_than", "100", False, None),
        ("response_time", "", "less_than", "быстро", False, "not_a_number"),
        ("response_time", "", "less_than", "nan", False, "not_a_number"),
        ("header", "content-type", "contains", "json", True, None),
        ("header", "X-None", "exists", "", False, None),
        ("header", "X-None", "equals", "1", False, "value_absent"),
        ("json_path", "$.ok", "equals", "true", True, None),
        ("json_path", "$.ok", "equals", "1", False, None),
        ("json_path", "$.n", "equals", "true", False, None),
        ("json_path", "$.n", "equals", "1.0", True, None),
        ("json_path", "$.ok", "greater_than", "0", False, "not_a_number"),
        ("json_path", "$.name", "equals", "Анна", True, None),
        ("json_path", "$.s", "equals", "5", True, None),
        ("json_path", "$.none", "exists", "", True, None),
        ("json_path", "$.none", "equals", "null", True, None),
        ("json_path", "$.absent", "not_exists", "", True, None),
        ("json_path", "$.tags", "contains", "b", True, None),
        ("json_path", "$.tags[*]", "equals", '["a", "b"]', True, None),
        ("json_path", "$", "contains", "tags", True, None),
        ("json_path", "$[", "exists", "", False, "invalid_json_path"),
        ("body_text", "", "contains", "Анна", True, None),
    ],
)
def test_operators(kind, target, operator, expected, passed, problem):
    assertion = Assertion(type=kind, target=target, operator=operator, expected=expected)
    result = evaluate(assertion, FakeResponse())
    assert (result.passed, result.problem) == (passed, problem)


@pytest.mark.parametrize(
    ("response", "kind", "problem"),
    [
        (FakeResponse(body="<html>"), "json_path", "body_not_json"),
        (FakeResponse(truncated="size"), "json_path", "truncated_body"),
        (FakeResponse(body="aGk=", body_encoding="base64"), "body_text", "binary_body"),
    ],
)
def test_unusable_body(response, kind, problem):
    result = evaluate(Assertion(type=kind, target="$.a", operator="not_exists"), response)
    assert (result.passed, result.problem) == (False, problem)
