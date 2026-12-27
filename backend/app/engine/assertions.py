import json
import math
from typing import Any, Protocol

import jsonpath
from jsonpath.exceptions import JSONPathError
from pydantic import BaseModel

from app.core.errors import AppError
from app.engine.spec import Assertion


class AssertedResponse(Protocol):
    status_code: int
    duration_ms: float
    headers: list[tuple[str, str]]
    body: str
    body_encoding: str
    truncated: str | None


class AssertionResult(BaseModel):
    type: str
    target: str
    operator: str
    expected: str
    actual: str | None
    passed: bool
    problem: str | None = None


class _Problem(Exception):
    def __init__(self, code: str) -> None:
        self.code = code


_ABSENT = object()


def extract(source: str, path: str, response: AssertedResponse) -> str | None:
    """The text of one value of the response, None when it is not there."""
    match source:
        case "status":
            return str(response.status_code)
        case "body":
            return response.body if response.body_encoding == "text" else None
        case "header":
            found = [v for k, v in response.headers if k.lower() == path.strip().lower()]
            return found[0] if found else None
        case "cookie":
            for key, value in response.headers:
                name, _, rest = value.partition("=")
                if key.lower() == "set-cookie" and name.strip() == path.strip():
                    return rest.partition(";")[0]
            return None
    try:
        matches = jsonpath.findall(path.strip(), json.loads(response.body))
    except ValueError, JSONPathError:
        return None
    if not matches:
        return None
    value = matches[0] if len(matches) == 1 else matches
    return value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)


def filter_json(path: str, body: str) -> str | None:
    """Returns the matching part as indented JSON, None when nothing matches."""
    try:
        document = json.loads(body)
    except ValueError as exc:
        raise AppError(422, "body_not_json", "The response is not JSON") from exc
    try:
        found = jsonpath.findall(path, document)
    except JSONPathError as exc:
        raise AppError(422, "invalid_json_path", "The JSONPath is invalid") from exc
    if not found:
        return None
    return json.dumps(found[0] if len(found) == 1 else found, ensure_ascii=False, indent=2)


def _json_path(path: str, response: AssertedResponse) -> Any:
    if response.truncated:
        raise _Problem("truncated_body")
    try:
        document = json.loads(response.body)
    except ValueError as exc:
        raise _Problem("body_not_json") from exc
    try:
        found = jsonpath.findall(path, document)
    except JSONPathError as exc:
        raise _Problem("invalid_json_path") from exc
    if not found:
        return _ABSENT
    return found[0] if len(found) == 1 else found


def _actual(assertion: Assertion, response: AssertedResponse) -> Any:
    match assertion.type:
        case "status":
            return response.status_code
        case "response_time":
            return response.duration_ms
        case "header":
            name = assertion.target.strip().lower()
            values = [value for key, value in response.headers if key.lower() == name]
            return ", ".join(values) if values else _ABSENT
        case "json_path":
            return _json_path(assertion.target, response)
        case "body_text":
            if response.body_encoding != "text":
                raise _Problem("binary_body")
            return response.body or _ABSENT


def _same_json(left: Any, right: Any) -> bool:
    """Python treats True as 1; JSON does not."""
    if isinstance(left, bool) or isinstance(right, bool):
        return left is right
    if isinstance(left, list) and isinstance(right, list):
        return len(left) == len(right) and all(map(_same_json, left, right, strict=True))
    if isinstance(left, dict) and isinstance(right, dict):
        return left.keys() == right.keys() and all(
            _same_json(value, right[key]) for key, value in left.items()
        )
    return bool(left == right)


def _equals(actual: Any, expected: str) -> bool:
    if isinstance(actual, str) and actual == expected:
        return True
    try:
        return _same_json(actual, json.loads(expected))
    except ValueError:
        return False


def _number(value: Any) -> float:
    if isinstance(value, bool):
        raise _Problem("not_a_number")
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise _Problem("not_a_number") from exc
    if not math.isfinite(number):
        raise _Problem("not_a_number")
    return number


def _contains(actual: Any, expected: str) -> bool:
    if isinstance(actual, list):
        return any(_equals(item, expected) for item in actual)
    if isinstance(actual, dict):
        return expected in actual
    return expected in _display(actual)


def _display(value: Any) -> str:
    return value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)


def _compare(operator: str, actual: Any, expected: str) -> bool:
    if operator == "exists":
        return actual is not _ABSENT
    if operator == "not_exists":
        return actual is _ABSENT
    if actual is _ABSENT:
        raise _Problem("value_absent")
    match operator:
        case "equals":
            return _equals(actual, expected)
        case "not_equals":
            return not _equals(actual, expected)
        case "less_than":
            return _number(actual) < _number(expected)
        case "greater_than":
            return _number(actual) > _number(expected)
        case _:
            return _contains(actual, expected)


def evaluate(assertion: Assertion, response: AssertedResponse) -> AssertionResult:
    actual: Any = _ABSENT
    problem = None
    try:
        actual = _actual(assertion, response)
        passed = _compare(assertion.operator, actual, assertion.expected)
    except _Problem as exc:
        passed, problem = False, exc.code
    return AssertionResult(
        type=assertion.type,
        target=assertion.target,
        operator=assertion.operator,
        expected=assertion.expected,
        actual=None if actual is _ABSENT else _display(actual),
        passed=passed,
        problem=problem,
    )
