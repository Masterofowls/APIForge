from tempfile import SpooledTemporaryFile
from typing import Annotated

from fastapi import APIRouter, File, Request, UploadFile
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask

from app.database.models import Project
from app.database.session import SessionDep
from app.modules.backup.service import restore_backup, write_backup
from app.modules.workspace.schemas import ProjectOut
from app.modules.workspace.service import get_or_404

router = APIRouter(tags=["backup"])


@router.get("/backup")
def create_backup(
    request: Request, session: SessionDep, project_id: str | None = None, secrets: bool = False
) -> StreamingResponse:
    if project_id:
        get_or_404(session, Project, project_id)
    archive = SpooledTemporaryFile(max_size=10 * 1024 * 1024)  # noqa: SIM115 - closed after sending
    write_backup(session, request.app.state.settings.files_dir, archive, project_id, secrets)
    archive.seek(0)
    return StreamingResponse(
        iter(lambda: archive.read(64 * 1024), b""),
        media_type="application/zip",
        background=BackgroundTask(archive.close),
    )


@router.post("/backup/restore", response_model=list[ProjectOut], status_code=201)
def restore(
    file: Annotated[UploadFile, File()], request: Request, session: SessionDep
) -> list[Project]:
    return restore_backup(session, request.app.state.settings.files_dir, file.file)
