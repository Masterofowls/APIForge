import shutil
from typing import Annotated

from fastapi import APIRouter, File, Request, UploadFile

from app.core.errors import AppError
from app.database.models import StoredFile, new_id
from app.database.session import SessionDep
from app.modules.workspace.schemas import OutputModel

MAX_FILE_BYTES = 50 * 1024 * 1024

router = APIRouter(tags=["files"])


class FileOut(OutputModel):
    id: str
    name: str
    size: int


@router.post("/files", response_model=FileOut, status_code=201)
def upload_file(
    file: Annotated[UploadFile, File()], request: Request, session: SessionDep
) -> StoredFile:
    if (file.size or 0) > MAX_FILE_BYTES:
        raise AppError(413, "file_too_large", "The file is larger than 50 MB")
    stored = StoredFile(
        id=new_id(),
        name=(file.filename or "file")[-300:],
        content_type=(file.content_type or "application/octet-stream")[:200],
        size=file.size or 0,
    )
    files_dir = request.app.state.settings.files_dir
    files_dir.mkdir(parents=True, exist_ok=True)
    # The name on disk is generated, so the uploaded name never becomes a path.
    with (files_dir / stored.id).open("wb") as target:
        shutil.copyfileobj(file.file, target)
    session.add(stored)
    session.commit()
    return stored
