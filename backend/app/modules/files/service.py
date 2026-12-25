from pathlib import Path

from sqlalchemy.orm import Session, sessionmaker

from app.core.errors import AppError
from app.database.models import StoredFile
from app.engine.executor import FileLookup, LocalFile


def file_lookup(session_factory: sessionmaker[Session], files_dir: Path) -> FileLookup:
    def find(file_id: str) -> LocalFile:
        with session_factory() as session:
            stored = session.get(StoredFile, file_id) if file_id else None
        if stored is None or not (files_dir / stored.id).is_file():
            raise AppError(422, "file_missing", "Choose the file again")
        return LocalFile(files_dir / stored.id, stored.name, stored.content_type)

    return find
