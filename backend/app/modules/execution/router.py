from collections.abc import Sequence
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select

from app.database.models import HistoryEntry, HistoryResponse, Project
from app.database.session import SessionDep
from app.engine.assertions import AssertionResult, filter_json
from app.engine.executor import ExecutionResult
from app.engine.spec import RequestSpec
from app.modules.environments.service import load_variables, save_changes
from app.modules.execution.preview import PreviewOut, build_preview
from app.modules.execution.service import record_history
from app.modules.files.service import file_lookup
from app.modules.workspace.schemas import InputModel, OutputModel
from app.modules.workspace.service import get_or_404, resolve_auth

router = APIRouter(tags=["execution"])


class RequestInput(InputModel):
    project_id: str
    environment_id: str | None = None
    # Where an inherited authorization comes from.
    collection_id: str | None = None
    spec: RequestSpec


class PreviewInput(RequestInput):
    show_secrets: bool = False


class ExecuteInput(RequestInput):
    request_name: str = Field(default="", max_length=300)
    save_history: bool = True


class FilterInput(InputModel):
    path: str = Field(min_length=1, max_length=1000)
    body: str


class FilterOut(BaseModel):
    result: str | None


class ExecuteOut(OutputModel):
    method: str
    url: str
    status_code: int
    reason: str
    headers: list[tuple[str, str]]
    body: str
    body_encoding: str
    truncated: str | None
    size: int
    duration_ms: float
    error: dict[str, str] | None
    assertions: list[AssertionResult]
    history_id: str | None
    console: list[str]
    captured: list[str]


class HistoryItem(OutputModel):
    id: str
    request_name: str
    source: str
    created_at: datetime
    method: str
    url: str
    status_code: int | None
    duration_ms: float
    size: int
    error_code: str | None


class StoredResponse(OutputModel):
    headers: list[tuple[str, str]]
    body: str
    truncated: bool


class HistoryDetail(HistoryItem):
    spec: RequestSpec
    body_omitted: bool
    response: StoredResponse | None = None


class HistoryPage(BaseModel):
    items: list[HistoryItem]
    total: int


@router.post("/execute", response_model=ExecuteOut)
def execute_request(data: ExecuteInput, request: Request, session: SessionDep) -> ExecutionResult:
    get_or_404(session, Project, data.project_id)
    variables, _ = load_variables(session, data.project_id, data.environment_id)
    spec = resolve_auth(session, data.spec, data.project_id, data.collection_id)
    # The database stays free while the remote server is answering.
    session.rollback()
    result = request.app.state.sender.send(data.project_id, spec, variables)
    save_changes(session, data.environment_id, variables.changes)
    session.commit()
    if data.save_history and session.get(Project, data.project_id) is not None:
        result.history_id = record_history(
            session,
            project_id=data.project_id,
            request_name=data.request_name,
            source="manual",
            spec=spec,
            result=result,
            variables=variables,
        )
        session.commit()
    return result


@router.post("/preview")
def preview_request(data: PreviewInput, request: Request, session: SessionDep) -> PreviewOut:
    """Shows what would be sent, without sending it."""
    get_or_404(session, Project, data.project_id)
    variables, _ = load_variables(session, data.project_id, data.environment_id)
    spec = resolve_auth(session, data.spec, data.project_id, data.collection_id)
    session.rollback()
    state = request.app.state
    find_file = file_lookup(state.session_factory, state.settings.files_dir)
    return build_preview(spec, variables, find_file, show_secrets=data.show_secrets)


@router.post("/response/filter")
def filter_response(data: FilterInput) -> FilterOut:
    return FilterOut(result=filter_json(data.path, data.body))


@router.get("/projects/{project_id}/history", response_model=HistoryPage)
def list_history(
    project_id: str,
    session: SessionDep,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
    search: Annotated[str, Query(max_length=200)] = "",
) -> dict[str, Any]:
    get_or_404(session, Project, project_id)
    conditions = [HistoryEntry.project_id == project_id]
    if search.strip():
        conditions.append(HistoryEntry.url.icontains(search.strip(), autoescape=True))
    query = (
        select(HistoryEntry)
        .where(*conditions)
        .order_by(HistoryEntry.created_at.desc(), HistoryEntry.id)
        .limit(limit)
        .offset(offset)
    )
    items: Sequence[HistoryEntry] = session.scalars(query).all()
    total = session.scalar(select(func.count()).select_from(HistoryEntry).where(*conditions))
    return {"items": items, "total": total or 0}


@router.get("/history/{entry_id}", response_model=HistoryDetail)
def get_history_entry(entry_id: str, session: SessionDep) -> HistoryDetail:
    detail = HistoryDetail.model_validate(get_or_404(session, HistoryEntry, entry_id))
    if response := session.get(HistoryResponse, entry_id):
        detail.response = StoredResponse.model_validate(response)
    return detail


@router.delete("/projects/{project_id}/history", status_code=204)
def clear_history(project_id: str, session: SessionDep) -> None:
    get_or_404(session, Project, project_id)
    session.execute(delete(HistoryEntry).where(HistoryEntry.project_id == project_id))
    session.commit()
