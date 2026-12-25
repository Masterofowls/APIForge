import os
import sqlite3
from contextlib import closing

import pytest

from app.core.previous import MARKER, REPLACED, import_previous_data


def database(path, value, changed_at):
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(path)) as connection, connection:
        connection.execute("CREATE TABLE note (text TEXT)")
        connection.execute("INSERT INTO note VALUES (?)", (value,))
    os.utime(path, (changed_at, changed_at))


def read(path):
    with closing(sqlite3.connect(path)) as connection:
        return connection.execute("SELECT text FROM note").fetchone()[0]


@pytest.fixture
def folders(tmp_path):
    return tmp_path / "app.apiforge.desktop", tmp_path / "app.apiforge.native" / "data"


def test_newer_data_of_0_3_replaces_the_old_and_keeps_it_aside(folders):
    current, previous = folders
    database(current / "apiforge.db", "0.2", 1_000)
    database(previous / "apiforge.db", "0.3", 2_000)
    (previous / "files").mkdir()
    (previous / "files" / "one").write_text("file")

    import_previous_data(current)

    assert read(current / "apiforge.db") == "0.3"
    assert read(current / REPLACED) == "0.2"
    assert (current / "files" / "one").read_text() == "file"
    assert read(previous / "apiforge.db") == "0.3"
    assert (current / MARKER).exists()


def test_first_start_without_own_database(folders):
    current, previous = folders
    database(previous / "apiforge.db", "0.3", 1_000)

    import_previous_data(current)

    assert read(current / "apiforge.db") == "0.3"
    assert not (current / REPLACED).exists()


def test_newer_own_data_stays(folders):
    current, previous = folders
    database(current / "apiforge.db", "mine", 2_000)
    database(previous / "apiforge.db", "0.3", 1_000)

    import_previous_data(current)

    assert read(current / "apiforge.db") == "mine"


def test_data_is_taken_only_once(folders):
    current, previous = folders
    database(previous / "apiforge.db", "0.3", 1_000)
    import_previous_data(current)
    (current / "apiforge.db").unlink()

    import_previous_data(current)

    assert not (current / "apiforge.db").exists()


def test_other_data_folders_are_left_alone(tmp_path):
    database(tmp_path / "app.apiforge.native" / "data" / "apiforge.db", "0.3", 1_000)

    import_previous_data(tmp_path / ".data")

    assert not (tmp_path / ".data").exists()


def test_a_damaged_database_stops_the_start_and_is_tried_again(folders):
    current, previous = folders
    database(current / "apiforge.db", "0.2", 1_000)
    previous.mkdir(parents=True)
    (previous / "apiforge.db").write_bytes(b"not a database" * 100)

    with pytest.raises(sqlite3.DatabaseError):
        import_previous_data(current)

    assert read(current / "apiforge.db") == "0.2"
    assert not (current / MARKER).exists()
