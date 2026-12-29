import re
import uuid

from app.engine.variables import Variables


def test_a_new_value_for_every_place():
    first, second = Variables({}).resolve("{{$guid}} {{ $guid }}").split()
    assert uuid.UUID(first) != uuid.UUID(second)


def test_formats():
    variables = Variables({})
    assert int(variables.resolve("{{$timestamp}}")) > 1_700_000_000
    assert 0 <= int(variables.resolve("{{$randomInt}}")) <= 1000
    iso = variables.resolve("{{$isoTimestamp}}")
    assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z", iso)
    assert variables.take_problems() == ([], [])


def test_a_variable_wins_and_an_unknown_name_is_reported():
    variables = Variables({"$guid": "fixed", "id": "{{$randomInt}}"})
    assert variables.resolve("{{$guid}}") == "fixed"
    assert variables.resolve("{{id}}").isdigit()
    variables.resolve("{{$nothing}}")
    assert variables.take_problems() == (["$nothing"], [])
