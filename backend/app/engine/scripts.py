"""Runs request scripts in QuickJS: no files, no network, limited time and memory."""

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import quickjs

_RUNTIME = (Path(__file__).parent / "script_runtime.js").read_text(encoding="utf-8")
MEMORY_LIMIT = 64 * 1024 * 1024
TIME_LIMIT_SECONDS = 2


class ScriptError(Exception):
    pass


@dataclass
class ScriptResult:
    variables: dict[str, str] = field(default_factory=dict)
    unset: list[str] = field(default_factory=list)
    headers: list[tuple[str, str]] = field(default_factory=list)
    tests: list[dict[str, Any]] = field(default_factory=list)
    console: list[str] = field(default_factory=list)


def run_script(script: str, payload: dict[str, Any]) -> ScriptResult:
    context = quickjs.Context()
    context.set_memory_limit(MEMORY_LIMIT)
    context.set_time_limit(TIME_LIMIT_SECONDS)
    try:
        context.set("__payload", json.dumps(payload))
        context.eval(_RUNTIME)
        # A block keeps the names of the script apart from those of the runtime.
        context.eval(f"{{\n{script}\n}}")
        output = json.loads(context.eval("JSON.stringify(__out)"))
    except quickjs.JSException as exc:
        raise ScriptError(str(exc).splitlines()[0][:500]) from exc
    output["headers"] = [(name, value) for name, value in output["headers"]]
    return ScriptResult(**output)
