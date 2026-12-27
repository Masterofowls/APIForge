"""Writes the `apiforge` command that the built-in terminal puts on its PATH."""

import logging
import shlex
import sys
from pathlib import Path

logger = logging.getLogger(__name__)


def write_command(folder: Path) -> None:
    backend = Path(__file__).parents[2]
    frozen = getattr(sys, "frozen", False)
    program = [sys.executable] if frozen else [sys.executable, "-m", "app.server"]
    program.append("cli")
    batch = ["@echo off", "setlocal", 'set "PYTHONUTF8=1"']
    shell = ["#!/bin/sh", "export PYTHONUTF8=1"]
    if not frozen:
        batch.append(f'set "PYTHONPATH={backend}"')
        shell.append(f"export PYTHONPATH={shlex.quote(str(backend))}")
    batch.append(" ".join([f'"{program[0]}"', *program[1:], "%*"]))
    shell.append(f'exec {shlex.join(program)} "$@"')
    try:
        folder.mkdir(parents=True, exist_ok=True)
        # The batch file is read in the code page of the console, so it gets the one of the system.
        if sys.platform == "win32":
            (folder / "apiforge.cmd").write_text(
                "\n".join(batch) + "\n", encoding="oem", newline="\r\n"
            )
        else:
            script = folder / "apiforge"
            script.write_text("\n".join(shell) + "\n", encoding="utf-8", newline="\n")
            script.chmod(0o755)
    except OSError, UnicodeEncodeError:
        logger.warning("The apiforge command was not written", exc_info=True)
