"""Takes over the data of version 0.3, which kept it in a folder of its own.

The old files stay where they are, so that version keeps working with them.
"""

import logging
import os
import shutil
import sqlite3
from contextlib import closing
from pathlib import Path

# The data folder of the desktop app is named after its identifier.
CURRENT_ID = "app.apiforge.desktop"
PREVIOUS_ID = "app.apiforge.native"
DATABASE = "apiforge.db"
# Written after the data has been looked at, so that it happens only once.
MARKER = "imported-0.3"
# The database that 0.2 left in the current folder, kept in case it is needed.
REPLACED = "apiforge-before-0.4.db"

logger = logging.getLogger(__name__)


def _changed_at(database: Path) -> float:
    """SQLite writes the latest changes to the journal, not to the database."""
    files = (database, database.with_name(database.name + "-wal"))
    return max((file.stat().st_mtime for file in files if file.is_file()), default=0.0)


def _copy_database(source: Path, target: Path) -> None:
    target.unlink(missing_ok=True)
    with closing(sqlite3.connect(source)) as old, closing(sqlite3.connect(target)) as new:
        old.backup(new)


def _set_aside(database: Path, name: str) -> None:
    for suffix in ("", "-wal", "-shm"):
        file = database.with_name(database.name + suffix)
        if file.exists():
            os.replace(file, database.with_name(name + suffix))


def import_previous_data(data_dir: Path) -> None:
    if data_dir.name != CURRENT_ID or (data_dir / MARKER).exists():
        return
    source = data_dir.parent / PREVIOUS_ID / "data"
    if not (source / DATABASE).is_file():
        return
    data_dir.mkdir(parents=True, exist_ok=True)
    current = data_dir / DATABASE
    if _changed_at(source / DATABASE) >= _changed_at(current):
        copy = data_dir / f"{DATABASE}.import"
        _copy_database(source / DATABASE, copy)
        if (source / "files").is_dir():
            shutil.copytree(source / "files", data_dir / "files", dirs_exist_ok=True)
        _set_aside(current, REPLACED)
        # The last step: only a complete copy gets the real name.
        os.replace(copy, current)
        logger.info("Copied the data from %s", source)
    (data_dir / MARKER).write_text("", encoding="utf-8")
