"""Data rows of a run from CSV or JSON."""

import csv
import io
import json

from app.core.errors import AppError

MAX_ROWS = 1000
MAX_RUN_REQUESTS = 10_000


def _invalid(reason: str) -> AppError:
    return AppError(422, "invalid_data", "The data file cannot be read", {"reason": reason})


def _text(value: object) -> str:
    return value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)


def read_rows(content: str, kind: str) -> list[dict[str, str]]:
    """CSV takes names from the first line; JSON is a list of objects."""
    content = content.removeprefix("﻿")
    if kind == "json":
        try:
            document = json.loads(content)
        except ValueError as exc:
            raise _invalid(str(exc)) from exc
        if not isinstance(document, list) or not all(isinstance(i, dict) for i in document):
            raise _invalid("a list of objects is expected")
        rows = [{key: _text(value) for key, value in item.items()} for item in document]
    else:
        first = content.partition("\n")[0]
        delimiter = ";" if first.count(";") > first.count(",") else ","
        try:
            reader = csv.DictReader(io.StringIO(content), delimiter=delimiter, strict=True)
            rows = [
                {key.strip(): value or "" for key, value in row.items() if key is not None}
                for row in reader
            ]
        except csv.Error as exc:
            raise _invalid(str(exc)) from exc
    if not rows:
        raise _invalid("no rows")
    if len(rows) > MAX_ROWS:
        raise _invalid(f"more than {MAX_ROWS} rows")
    return rows
