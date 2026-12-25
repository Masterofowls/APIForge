from fastapi import APIRouter
from sqlalchemy import select

from app.database.models import Environment, Project, new_id
from app.database.session import SessionDep
from app.modules.environments.schemas import (
    EnvironmentCreate,
    EnvironmentOut,
    EnvironmentUpdate,
    VariableRename,
    VariableRenameOut,
)
from app.modules.environments.service import merge_variables, rename_variable, to_output
from app.modules.workspace.schemas import CopyInput
from app.modules.workspace.service import get_or_404

router = APIRouter(tags=["environments"])


@router.get("/projects/{project_id}/environments")
def list_environments(project_id: str, session: SessionDep) -> list[EnvironmentOut]:
    get_or_404(session, Project, project_id)
    query = (
        select(Environment)
        .where(Environment.project_id == project_id)
        .order_by(Environment.name, Environment.id)
    )
    return [to_output(item) for item in session.scalars(query)]


@router.post("/environments", status_code=201)
def create_environment(data: EnvironmentCreate, session: SessionDep) -> EnvironmentOut:
    get_or_404(session, Project, data.project_id)
    environment = Environment(
        project_id=data.project_id, name=data.name, variables=merge_variables([], data.variables)
    )
    session.add(environment)
    session.commit()
    return to_output(environment)


@router.patch("/environments/{environment_id}")
def update_environment(
    environment_id: str, data: EnvironmentUpdate, session: SessionDep
) -> EnvironmentOut:
    environment = get_or_404(session, Environment, environment_id)
    if data.name is not None:
        environment.name = data.name
    if data.variables is not None:
        environment.variables = merge_variables(environment.variables, data.variables)
    session.commit()
    return to_output(environment)


@router.post("/environments/{environment_id}/duplicate", status_code=201)
def duplicate_environment(
    environment_id: str, data: CopyInput, session: SessionDep
) -> EnvironmentOut:
    source = get_or_404(session, Environment, environment_id)
    copy = Environment(
        project_id=source.project_id,
        name=data.name,
        variables=[{**item, "id": new_id()} for item in source.variables],
    )
    session.add(copy)
    session.commit()
    return to_output(copy)


@router.post("/projects/{project_id}/variables/rename")
def rename_project_variable(
    project_id: str, data: VariableRename, session: SessionDep
) -> VariableRenameOut:
    """Renames a variable in every environment and in every place that uses it."""
    get_or_404(session, Project, project_id)
    result = rename_variable(session, project_id, data.old_key, data.new_key)
    session.commit()
    return result


@router.delete("/environments/{environment_id}", status_code=204)
def delete_environment(environment_id: str, session: SessionDep) -> None:
    session.delete(get_or_404(session, Environment, environment_id))
    session.commit()
