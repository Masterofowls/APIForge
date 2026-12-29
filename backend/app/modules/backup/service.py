"""A backup is a ZIP archive with backup.json and the files that requests send."""

import json
import re
import zipfile
from datetime import UTC, datetime
from pathlib import Path
from typing import IO, Any, Literal

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.errors import AppError
from app.database.models import (
    Collection,
    Environment,
    Project,
    SavedRequest,
    StoredFile,
    new_id,
)
from app.engine.spec import Auth, RequestSpec

MANIFEST = "backup.json"
MAX_MANIFEST = 200 * 1024 * 1024
MAX_FILE = 50 * 1024 * 1024
MAX_FILES = 10_000


class RequestData(BaseModel):
    name: str = Field(max_length=300)
    spec: RequestSpec
    folder: str | None = Field(default=None, max_length=600)


class CollectionData(BaseModel):
    name: str = Field(max_length=200)
    auth: Auth | None = None
    color: str | None = Field(default=None, max_length=20)
    icon: str | None = Field(default=None, max_length=20)
    folders: list[str] | None = None
    requests: list[RequestData] = []


class VariableData(BaseModel):
    key: str = Field(max_length=200)
    value: str = ""
    secret: bool = False
    enabled: bool = True


class EnvironmentData(BaseModel):
    name: str = Field(max_length=200)
    variables: list[VariableData] = []


class ProjectData(BaseModel):
    name: str = Field(max_length=200)
    collections: list[CollectionData] = []
    environments: list[EnvironmentData] = []


class FileData(BaseModel):
    id: str = Field(pattern=r"^[0-9a-f]{32}$")
    name: str = Field(max_length=300)
    content_type: str = Field(max_length=200)


class BackupData(BaseModel):
    format: Literal["apiforge-backup"] = "apiforge-backup"
    version: Literal[1] = 1
    created_at: datetime
    secrets_included: bool
    projects: list[ProjectData]
    files: list[FileData] = []


def file_ids(spec: RequestSpec) -> list[str]:
    return [i.file_id for i in [spec.body, *spec.body.fields, *spec.grpc.protos] if i.file_id]


# A reference to a variable, alone or after the name of an authorization scheme.
_REFERENCE = re.compile(r"((Bearer|Basic|Token) )?\{\{[^{}]*\}\}")
_SECRET_NAME = re.compile(r"authorization|cookie|token|secret|passw|api[-_]?key", re.IGNORECASE)


def _hidden(value: str) -> str:
    # A reference to a variable says nothing: the value of a secret one is left out.
    return value if _REFERENCE.fullmatch(value) else ""


def redact_auth(auth: Auth) -> None:
    auth.token = _hidden(auth.token)
    auth.password = _hidden(auth.password)
    auth.value = _hidden(auth.value)
    auth.client_secret = _hidden(auth.client_secret)
    auth.refresh_token = _hidden(auth.refresh_token)


def redact_spec(spec: RequestSpec) -> None:
    redact_auth(spec.auth)
    for item in [*spec.headers, *spec.params, *spec.body.fields]:
        if _SECRET_NAME.search(item.key):
            item.value = _hidden(item.value)


def write_backup(
    session: Session,
    files_dir: Path,
    target: IO[bytes],
    project_id: str | None,
    secrets: bool,
    redact: bool = False,
) -> None:
    query = select(Project).order_by(Project.created_at, Project.id)
    if project_id:
        query = query.where(Project.id == project_id)
    projects = []
    used_files: dict[str, None] = {}
    for project in session.scalars(query).all():
        collections = session.scalars(
            select(Collection)
            .where(Collection.project_id == project.id)
            .order_by(Collection.position, Collection.id)
            .options(selectinload(Collection.requests))
        ).all()
        environments = session.scalars(
            select(Environment)
            .where(Environment.project_id == project.id)
            .order_by(Environment.name, Environment.id)
        ).all()
        data = ProjectData(name=project.name)
        for collection in collections:
            requests = [
                RequestData(name=i.name, spec=i.spec, folder=i.folder) for i in collection.requests
            ]
            for request in requests:
                if redact:
                    redact_spec(request.spec)
                used_files |= dict.fromkeys(file_ids(request.spec))
            auth = Auth.model_validate(collection.auth) if collection.auth else None
            if redact and auth:
                redact_auth(auth)
            data.collections.append(
                CollectionData(
                    name=collection.name,
                    auth=auth,
                    color=collection.color,
                    icon=collection.icon,
                    folders=collection.folders,
                    requests=requests,
                )
            )
        for environment in environments:
            variables = [VariableData.model_validate(item) for item in environment.variables]
            for variable in variables:
                if variable.secret and not secrets:
                    variable.value = ""
            data.environments.append(EnvironmentData(name=environment.name, variables=variables))
        projects.append(data)

    backup = BackupData(created_at=datetime.now(UTC), secrets_included=secrets, projects=projects)
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
        for file_id in used_files:
            stored = session.get(StoredFile, file_id)
            path = files_dir / file_id
            if stored is None or not path.is_file():
                continue
            backup.files.append(
                FileData(id=stored.id, name=stored.name, content_type=stored.content_type)
            )
            archive.write(path, f"files/{stored.id}")
        archive.writestr(MANIFEST, backup.model_dump_json(indent=2))


def _invalid() -> AppError:
    return AppError(422, "invalid_backup", "Not an APIForge backup")


def _read(archive: zipfile.ZipFile, name: str, limit: int) -> bytes:
    with archive.open(name) as source:
        content = source.read(limit + 1)
    if len(content) > limit:
        raise _invalid()
    return content


def _replace_files(spec: RequestSpec, new_ids: dict[str, str]) -> dict[str, Any]:
    result = spec.model_dump()
    for item in [result["body"], *result["body"]["fields"], *result["grpc"]["protos"]]:
        if item["file_id"]:
            item["file_id"] = new_ids.get(item["file_id"])
    return result


def _free_name(name: str, taken: set[str]) -> str:
    candidate, number = name, 2
    while candidate in taken:
        suffix = f" ({number})"
        candidate, number = name[: 200 - len(suffix)] + suffix, number + 1
    taken.add(candidate)
    return candidate


def restore_backup(session: Session, files_dir: Path, source: IO[bytes]) -> list[Project]:
    """Always adds new projects: existing data is never replaced."""
    written: list[Path] = []
    try:
        with zipfile.ZipFile(source) as archive:
            backup = BackupData.model_validate(json.loads(_read(archive, MANIFEST, MAX_MANIFEST)))
            if len(backup.files) > MAX_FILES:
                raise _invalid()
            files_dir.mkdir(parents=True, exist_ok=True)
            new_ids = {}
            for file in backup.files:
                content = _read(archive, f"files/{file.id}", MAX_FILE)
                stored = StoredFile(
                    id=new_id(),
                    name=file.name,
                    content_type=file.content_type,
                    size=len(content),
                )
                written.append(files_dir / stored.id)
                written[-1].write_bytes(content)
                session.add(stored)
                new_ids[file.id] = stored.id
        projects = _add_projects(session, backup, new_ids)
        session.commit()
    except (zipfile.BadZipFile, KeyError, ValidationError, ValueError, RuntimeError) as exc:
        _discard(session, written)
        raise _invalid() from exc
    except Exception:
        _discard(session, written)
        raise
    return projects


def _discard(session: Session, written: list[Path]) -> None:
    session.rollback()
    for path in written:
        path.unlink(missing_ok=True)


def _add_projects(session: Session, backup: BackupData, new_ids: dict[str, str]) -> list[Project]:
    taken = set(session.scalars(select(Project.name)))
    projects = []
    for data in backup.projects:
        project = Project(id=new_id(), name=_free_name(data.name, taken))
        session.add(project)
        session.flush()
        for position, collection in enumerate(data.collections):
            session.add(
                Collection(
                    project_id=project.id,
                    name=collection.name,
                    auth=collection.auth.model_dump() if collection.auth else None,
                    color=collection.color,
                    icon=collection.icon,
                    folders=collection.folders,
                    position=position,
                    requests=[
                        SavedRequest(
                            name=request.name,
                            method=request.spec.method,
                            spec=_replace_files(request.spec, new_ids),
                            position=index,
                            folder=request.folder,
                        )
                        for index, request in enumerate(collection.requests)
                    ],
                )
            )
        for environment in data.environments:
            session.add(
                Environment(
                    project_id=project.id,
                    name=environment.name,
                    variables=[
                        {"id": new_id(), **variable.model_dump()}
                        for variable in environment.variables
                    ],
                )
            )
        projects.append(project)
    return projects
