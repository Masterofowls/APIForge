from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.database.models import Project
from app.database.session import SessionDep
from app.modules.folder.service import export_folder, import_folder
from app.modules.workspace.schemas import InputModel, ProjectOut
from app.modules.workspace.service import get_or_404

router = APIRouter(tags=["folder"])


class ExportInput(InputModel):
    project_id: str
    path: str = Field(min_length=1, max_length=2000)


class ImportInput(InputModel):
    path: str = Field(min_length=1, max_length=2000)
    # Removes from the project what the folder does not have.
    prune: bool = False


class Exported(BaseModel):
    written: int
    removed: int
    # Attached files stay on this computer.
    attachments: int


class Imported(BaseModel):
    project: ProjectOut
    changed: int
    removed: int = 0
    kept: int = 0


@router.post("/folder/export")
def export_project(data: ExportInput, session: SessionDep) -> Exported:
    get_or_404(session, Project, data.project_id)
    return Exported(**export_folder(session, data.project_id, data.path))


@router.post("/folder/import")
def import_project(data: ImportInput, session: SessionDep) -> Imported:
    project, counts = import_folder(session, data.path, data.prune)
    return Imported(project=ProjectOut.model_validate(project, from_attributes=True), **counts)
