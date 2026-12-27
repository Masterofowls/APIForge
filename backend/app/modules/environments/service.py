import re
from collections.abc import Sequence
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.errors import AppError
from app.database.models import Collection, Environment, new_id
from app.engine.variables import PLACEHOLDER, Variables, is_sensitive
from app.modules.environments.schemas import (
    EnvironmentOut,
    VariableInput,
    VariableOut,
    VariableRenameOut,
)
from app.modules.workspace.service import get_or_404


def merge_variables(
    stored: Sequence[dict[str, Any]], incoming: Sequence[VariableInput]
) -> list[dict[str, Any]]:
    by_id = {item["id"]: item for item in stored}
    active_keys: set[str] = set()
    merged = []
    for item in incoming:
        previous = by_id.get(item.id) if item.id else None
        if item.enabled and item.key in active_keys:
            raise AppError(
                422, "duplicate_variable", "Variable names must be unique", {"names": [item.key]}
            )
        if item.enabled:
            active_keys.add(item.key)
        value = item.value
        if value is None and previous is not None:
            if previous["secret"] and not item.secret:
                raise AppError(
                    422,
                    "secret_value_required",
                    "Enter a new value to make the variable visible",
                    {"names": [item.key]},
                )
            value = previous["value"]
        merged.append(
            {
                "id": previous["id"] if previous else new_id(),
                "key": item.key,
                "value": value or "",
                "secret": item.secret,
                "enabled": item.enabled,
            }
        )
    return merged


def to_output(environment: Environment) -> EnvironmentOut:
    return EnvironmentOut(
        id=environment.id,
        project_id=environment.project_id,
        name=environment.name,
        variables=[
            VariableOut(
                id=item["id"],
                key=item["key"],
                value=None if item["secret"] else item["value"],
                has_value=bool(item["value"]),
                secret=item["secret"],
                enabled=item["enabled"],
            )
            for item in environment.variables
        ],
    )


def _replace_references(value: Any, old: str, new: str) -> Any:
    match value:
        case str():
            return PLACEHOLDER.sub(
                lambda match: f"{{{{{new}}}}}" if match.group(1) == old else match.group(0), value
            )
        case list():
            return [_replace_references(item, old, new) for item in value]
        case dict():
            return {key: _replace_references(item, old, new) for key, item in value.items()}
    return value


def rename_variable(session: Session, project_id: str, old: str, new: str) -> VariableRenameOut:
    environments = session.scalars(select(Environment).where(Environment.project_id == project_id))
    collections = session.scalars(
        select(Collection)
        .where(Collection.project_id == project_id)
        .options(selectinload(Collection.requests))
    )
    changed = VariableRenameOut(environments=0, requests=0)
    if old == new:
        return changed
    for environment in environments.all():
        keys = {item["key"] for item in environment.variables}
        if old in keys and new in keys:
            raise AppError(
                409, "duplicate_variable", "Variable names must be unique", {"names": [new]}
            )
        variables = [
            {
                **item,
                "key": new if item["key"] == old else item["key"],
                "value": _replace_references(item["value"], old, new),
            }
            for item in environment.variables
        ]
        if variables != environment.variables:
            environment.variables = variables
            changed.environments += 1
    for collection in collections.all():
        collection.auth = _replace_references(collection.auth, old, new)
        for request in collection.requests:
            spec = _replace_references(request.spec, old, new)
            if spec != request.spec:
                request.spec = spec
                changed.requests += 1
    return changed


def save_changes(
    session: Session, environment_id: str | None, changes: dict[str, str | None]
) -> None:
    """Writes what requests and scripts have set into the environment."""
    environment = session.get(Environment, environment_id) if environment_id else None
    if environment is None or not changes:
        return
    pending = dict(changes)
    variables = []
    for item in environment.variables:
        if item["enabled"] and item["key"] in pending:
            value = pending.pop(item["key"])
            if value is None:
                continue
            item = {**item, "value": value}
        variables.append(item)
    for key, value in pending.items():
        if value is not None and re.fullmatch(r"[\w.-]{1,200}", key):
            variables.append(
                {
                    "id": new_id(),
                    "key": key,
                    "value": value,
                    "secret": is_sensitive(key),
                    "enabled": True,
                }
            )
    environment.variables = variables


def load_variables(
    session: Session, project_id: str, environment_id: str | None
) -> tuple[Variables, str | None]:
    if environment_id is None:
        return Variables({}), None
    environment = get_or_404(session, Environment, environment_id)
    if environment.project_id != project_id:
        raise AppError(409, "project_mismatch", "The environment belongs to another project")
    active = [item for item in environment.variables if item["enabled"]]
    values = {item["key"]: item["value"] for item in active}
    return Variables(values, [i["value"] for i in active if i["secret"]]), environment.name
