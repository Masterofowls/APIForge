"""The data of the database as entities without secrets, and entities back into it."""

from typing import Any

from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.database.models import Collection, Environment, Project, SavedRequest
from app.engine.spec import Auth, RequestSpec
from app.modules.backup.service import (
    VariableData,
    file_ids,
    redact_auth,
    redact_spec,
)
from app.modules.sync.merge import Entities, Entity, kind

ID = r"^[0-9a-f]{32}$"


class ProjectEntity(BaseModel):
    id: str = Field(pattern=ID)
    name: str = Field(max_length=200)


class CollectionEntity(BaseModel):
    id: str = Field(pattern=ID)
    project_id: str = Field(pattern=ID)
    name: str = Field(max_length=200)
    position: int = 0
    auth: Auth | None = None
    color: str | None = Field(default=None, max_length=20)
    icon: str | None = Field(default=None, max_length=20)
    folders: list[str] | None = None


class RequestEntity(BaseModel):
    id: str = Field(pattern=ID)
    collection_id: str = Field(pattern=ID)
    name: str = Field(max_length=300)
    folder: str | None = Field(default=None, max_length=600)
    position: int = 0
    spec: RequestSpec


class SyncedVariable(VariableData):
    id: str = Field(max_length=64)


class EnvironmentEntity(BaseModel):
    id: str = Field(pattern=ID)
    project_id: str = Field(pattern=ID)
    name: str = Field(max_length=200)
    variables: list[SyncedVariable] = []


MODELS: dict[str, type[BaseModel]] = {
    "project": ProjectEntity,
    "collection": CollectionEntity,
    "request": RequestEntity,
    "environment": EnvironmentEntity,
}
TABLES: dict[str, Any] = {
    "project": Project,
    "collection": Collection,
    "environment": Environment,
    "request": SavedRequest,
}


def normalize(key: str, data: Any) -> Entity:
    """Reads an entity written by any version and drops what must not be shared."""
    entity = MODELS[kind(key)].model_validate(data)
    if isinstance(entity, CollectionEntity) and entity.auth:
        redact_auth(entity.auth)
    elif isinstance(entity, RequestEntity):
        redact_spec(entity.spec)
    elif isinstance(entity, EnvironmentEntity):
        for variable in entity.variables:
            if variable.secret:
                variable.value = ""
    return entity.model_dump(mode="json")


def read_local(session: Session, aliases: dict[str, str]) -> Entities:
    """`aliases` gives a local project the identifier that it has in the shared copy."""
    entities: Entities = {}

    def add(kind_: str, row: Any) -> None:
        names = MODELS[kind_].model_fields
        data = {name: getattr(row, name) for name in names}
        if kind_ == "project":
            data["id"] = aliases.get(data["id"], data["id"])
        elif "project_id" in data:
            data["project_id"] = aliases.get(data["project_id"], data["project_id"])
        key = f"{kind_}:{data['id']}"
        entities[key] = normalize(key, data)

    for kind_, table in TABLES.items():
        for row in session.scalars(select(table)):
            add(kind_, row)
    return entities


def used_files(entities: Entities) -> set[str]:
    return {
        file_id
        for key, entity in entities.items()
        if kind(key) == "request"
        for file_id in file_ids(RequestSpec.model_validate(entity["spec"]))
    }


def _keep_auth(new: dict[str, Any], old: dict[str, Any] | None) -> None:
    for name in ("token", "password", "value", "client_secret", "refresh_token"):
        if old and not new.get(name) and old.get("type") == new.get("type"):
            new[name] = old.get(name, new.get(name))


def _keep_rows(new: list[dict[str, Any]], old: list[dict[str, Any]], key: str = "key") -> None:
    values = {row[key]: row["value"] for row in old}
    for row in new:
        if not row["value"]:
            row["value"] = values.get(row[key], "")


def _keep_secrets(kind_: str, data: dict[str, Any], row: Any) -> None:
    """The shared copy has no secrets, so the ones on this computer stay."""
    if kind_ == "collection" and data["auth"]:
        _keep_auth(data["auth"], row.auth)
    elif kind_ == "environment":
        secret = [item for item in data["variables"] if item["secret"]]
        _keep_rows(secret, row.variables, "id")
    elif kind_ == "request":
        spec, old = data["spec"], RequestSpec.model_validate(row.spec).model_dump(mode="json")
        _keep_auth(spec["auth"], old["auth"])
        for part in ("headers", "params"):
            _keep_rows(spec[part], old[part])


def write_local(
    session: Session, entities: Entities, before: Entities, aliases: dict[str, str]
) -> None:
    """Makes the database equal to `entities`, touching only what differs from `before`."""
    local_ids = {shared: local for local, shared in aliases.items()}
    for kind_, table in TABLES.items():
        for key, entity in entities.items():
            if kind(key) != kind_ or before.get(key) == entity:
                continue
            data = {**entity}
            if kind_ == "project":
                data["id"] = local_ids.get(data["id"], data["id"])
            elif "project_id" in data:
                data["project_id"] = local_ids.get(data["project_id"], data["project_id"])
            row = session.get(table, data["id"])
            if row is None:
                row = table(id=data.pop("id"))
                session.add(row)
            else:
                _keep_secrets(kind_, data, row)
                del data["id"]
            for name, value in data.items():
                setattr(row, name, value)
            if kind_ == "request":
                row.method = data["spec"]["method"]
        session.flush()
    for kind_, table in reversed(TABLES.items()):
        gone = [
            entity["id"]
            for key, entity in before.items()
            if kind(key) == kind_ and key not in entities
        ]
        if kind_ == "project":
            gone = [local_ids.get(item, item) for item in gone]
        if gone:
            session.execute(delete(table).where(table.id.in_(gone)))
    session.expire_all()


def match_projects(
    local: Entities, remote: Entities, aliases: dict[str, str], base: dict[str, str]
) -> dict[str, str]:
    """Every computer creates its own first project: one with the name of a shared
    project that neither side knows by identifier is the same project."""
    taken = {entity["id"] for key, entity in local.items() if kind(key) == "project"}
    free = {
        entity["name"]: entity["id"]
        for key, entity in remote.items()
        if kind(key) == "project" and entity["id"] not in taken
    }
    found = {}
    for key, entity in local.items():
        new = kind(key) == "project" and key not in remote and key not in base
        if new and (shared := free.pop(entity["name"], None)):
            found[entity["id"]] = shared
    return aliases | found
