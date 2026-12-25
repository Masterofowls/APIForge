from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import select

from app.core.errors import AppError
from app.database.models import Collection, Environment, Project, SavedRequest, new_id
from app.database.session import SessionDep
from app.modules.samples.service import (
    COMMON_VARIABLES,
    NAME,
    SECRET_VARIABLES,
    find_service,
    sample_requests,
)
from app.modules.workspace.service import get_or_404, next_collection_position

router = APIRouter(tags=["samples"])


class SamplesOut(BaseModel):
    collection_id: str
    environment_id: str
    service: str


@router.post("/projects/{project_id}/samples")
def prepare_samples(project_id: str, session: SessionDep) -> SamplesOut:
    """Adds the sample collection once and points its environment at a service that answers."""
    get_or_404(session, Project, project_id)
    # The database stays free while the services are answering.
    session.rollback()
    service = find_service()
    if service is None:
        raise AppError(503, "samples_unavailable", "No public echo service is available")
    get_or_404(session, Project, project_id)

    collection = session.scalar(
        select(Collection)
        .where(Collection.project_id == project_id, Collection.name == NAME)
        .order_by(Collection.position)
        .limit(1)
    )
    if collection is None:
        collection = Collection(
            project_id=project_id, name=NAME, position=next_collection_position(session, project_id)
        )
        session.add(collection)
    if not collection.requests:
        collection.requests = [
            SavedRequest(name=name, method=spec.method, spec=spec.model_dump(), position=position)
            for position, (name, spec) in enumerate(sample_requests())
        ]

    environment = session.scalar(
        select(Environment)
        .where(Environment.project_id == project_id, Environment.name == NAME)
        .order_by(Environment.id)
        .limit(1)
    )
    if environment is None:
        environment = Environment(project_id=project_id, name=NAME, variables=[])
        session.add(environment)
    known = {item["key"] for item in environment.variables}
    common = {key: value for key, value in COMMON_VARIABLES.items() if key not in known}
    fresh = service.variables() | common
    environment.variables = [
        *(item for item in environment.variables if item["key"] not in fresh),
        *(
            {
                "id": new_id(),
                "key": key,
                "value": value,
                "secret": key in SECRET_VARIABLES,
                "enabled": True,
            }
            for key, value in fresh.items()
        ),
    ]
    session.commit()
    return SamplesOut(
        collection_id=collection.id, environment_id=environment.id, service=service.name
    )
