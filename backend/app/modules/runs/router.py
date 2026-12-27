from collections.abc import Sequence
from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from app.core.errors import AppError
from app.database.models import Collection, Project, Run
from app.database.session import SessionDep
from app.engine.assertions import AssertionResult
from app.engine.spec import RequestSpec
from app.modules.environments.service import load_variables
from app.modules.runs.data import MAX_RUN_REQUESTS, read_rows
from app.modules.runs.manager import RunItem
from app.modules.workspace.schemas import InputModel, OutputModel
from app.modules.workspace.service import get_or_404, in_tree_order, with_collection_auth

router = APIRouter(tags=["runs"])


class RunCreate(InputModel):
    environment_id: str | None = None
    # The text of a CSV or JSON file: every row is one pass through the collection.
    data: str | None = Field(default=None, max_length=2_000_000)
    data_format: Literal["csv", "json"] = "csv"


class RunSummary(OutputModel):
    id: str
    collection_id: str | None
    collection_name: str
    environment_name: str | None
    status: str
    started_at: datetime
    duration_ms: float
    total: int
    passed: int
    failed: int


class RunResultOut(OutputModel):
    id: str
    request_name: str
    method: str
    url: str
    status_code: int | None
    duration_ms: float
    passed: bool
    iteration: int | None
    error: dict[str, str] | None
    assertions: list[AssertionResult]


class RunDetail(RunSummary):
    results: list[RunResultOut]


class RunPage(BaseModel):
    items: list[RunSummary]
    total: int


@router.post("/collections/{collection_id}/runs", response_model=RunSummary, status_code=201)
def start_run(collection_id: str, data: RunCreate, request: Request, session: SessionDep) -> Run:
    collection = get_or_404(session, Collection, collection_id)
    if not collection.requests:
        raise AppError(409, "empty_collection", "The collection has no requests")
    variables, environment_name = load_variables(
        session, collection.project_id, data.environment_id
    )
    items = [
        RunItem(item.name, with_collection_auth(RequestSpec.model_validate(item.spec), collection))
        for item in in_tree_order(collection)
    ]
    rows = None if data.data is None else read_rows(data.data, data.data_format)
    total = len(items) * len(rows or [{}])
    if total > MAX_RUN_REQUESTS:
        raise AppError(422, "run_too_large", "The run has too many requests", {"limit": total})
    run = Run(
        project_id=collection.project_id,
        collection_id=collection.id,
        collection_name=collection.name,
        environment_name=environment_name,
        total=total,
    )
    session.add(run)
    session.commit()
    request.app.state.runs.start(
        run.id, run.project_id, items, variables, data.environment_id, rows
    )
    return run


@router.get("/projects/{project_id}/runs", response_model=RunPage)
def list_runs(
    project_id: str,
    session: SessionDep,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, Any]:
    get_or_404(session, Project, project_id)
    query = (
        select(Run)
        .where(Run.project_id == project_id)
        .order_by(Run.started_at.desc(), Run.id)
        .limit(limit)
        .offset(offset)
    )
    items: Sequence[Run] = session.scalars(query).all()
    total = session.scalar(
        select(func.count()).select_from(Run).where(Run.project_id == project_id)
    )
    return {"items": items, "total": total or 0}


@router.get("/runs/{run_id}", response_model=RunDetail)
def get_run(run_id: str, session: SessionDep) -> Run:
    return get_or_404(session, Run, run_id)


@router.post("/runs/{run_id}/cancel", status_code=202)
def cancel_run(run_id: str, request: Request, session: SessionDep) -> None:
    get_or_404(session, Run, run_id)
    request.app.state.runs.cancel(run_id)


@router.delete("/runs/{run_id}", status_code=204)
def delete_run(run_id: str, request: Request, session: SessionDep) -> None:
    run = get_or_404(session, Run, run_id)
    request.app.state.runs.cancel(run_id)
    session.delete(run)
    session.commit()
