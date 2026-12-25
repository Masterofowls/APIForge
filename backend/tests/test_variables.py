import pytest

from app.core.errors import AppError
from app.engine.variables import Variables


def test_resolves_nested_values():
    variables = Variables({"host": "x.dev", "base": "https://{{host}}"})
    assert variables.resolve("{{ base }}/v1") == "https://x.dev/v1"
    variables.raise_for_problems()


@pytest.mark.parametrize(
    ("values", "text", "code", "names"),
    [
        ({}, "{{b}} {{a}}", "unknown_variables", ["a", "b"]),
        ({"a": "{{b}}", "b": "{{a}}"}, "{{a}}", "cyclic_variables", ["a"]),
    ],
)
def test_reports_problem_names(values, text, code, names):
    variables = Variables(values)
    variables.resolve(text)
    with pytest.raises(AppError) as caught:
        variables.raise_for_problems()
    assert (caught.value.code, caught.value.details["names"]) == (code, names)
    variables.raise_for_problems()


def test_masks_plain_and_encoded_secret():
    variables = Variables({}, ["a b/c", ""])
    assert variables.mask("x=a b/c&y=a%20b%2Fc&z=a+b%2Fc") == "x=***&y=***&z=***"
