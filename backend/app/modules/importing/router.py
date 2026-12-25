from typing import Annotated

from fastapi import APIRouter
from pydantic import BaseModel, Field, model_validator

from app.database.models import Project
from app.database.session import SessionDep
from app.engine.spec import RequestSpec
from app.modules.importing.curl import parse_curl
from app.modules.importing.service import (
    MAX_DOCUMENT,
    ImportOut,
    PreviewOut,
    download,
    import_document,
    preview_document,
    read_document,
)
from app.modules.workspace.schemas import InputModel
from app.modules.workspace.service import get_or_404

router = APIRouter(tags=["import"])


class ImportInput(InputModel):
    """Either the text of a file or a link to it."""

    content: Annotated[str, Field(max_length=MAX_DOCUMENT)] | None = None
    url: Annotated[str, Field(max_length=2000)] | None = None

    @model_validator(mode="after")
    def check_source(self) -> ImportInput:
        if (self.content is None) == (self.url is None):
            raise ValueError("Pass either content or url")
        return self


class CurlInput(InputModel):
    command: str = Field(max_length=10_000_000)


class CurlOut(BaseModel):
    spec: RequestSpec
    files_skipped: int


@router.post("/projects/{project_id}/import", status_code=201)
def import_file(project_id: str, data: ImportInput, session: SessionDep) -> ImportOut:
    get_or_404(session, Project, project_id)
    # The database stays free while the file is downloading.
    session.rollback()
    content = data.content if data.content is not None else download(data.url or "")
    return import_document(session, project_id, read_document(content), data.url or "")


@router.post("/projects/{project_id}/import/preview")
def preview_file(project_id: str, data: ImportInput, session: SessionDep) -> PreviewOut:
    get_or_404(session, Project, project_id)
    session.rollback()
    content = data.content if data.content is not None else download(data.url or "")
    return preview_document(read_document(content), data.url or "")


@router.post("/curl/parse")
def parse_command(data: CurlInput) -> CurlOut:
    spec, files = parse_curl(data.command)
    return CurlOut(spec=spec, files_skipped=files)
