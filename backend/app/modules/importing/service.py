import json
from typing import Any, Literal

import httpx
import yaml
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.database.models import Collection, Environment, SavedRequest, new_id
from app.engine.spec import RequestSpec
from app.modules.importing.openapi import is_openapi, parse_openapi
from app.modules.postman.converter import parse_collection, parse_environment
from app.modules.workspace.service import next_collection_position

MAX_DOCUMENT = 20_000_000
# JSON is read by the json module, so the loader only ever sees real YAML.
_LOADER = getattr(yaml, "CSafeLoader", yaml.SafeLoader)


class ImportWarning(BaseModel):
    code: str
    count: int


class ImportOut(BaseModel):
    collection_id: str | None
    collection_name: str | None
    requests: int
    environment_id: str | None
    environment_name: str | None
    warnings: list[ImportWarning]


def unsupported() -> AppError:
    return AppError(422, "unsupported_import", "Not a Postman collection or an OpenAPI description")


def read_document(content: str) -> dict[str, Any]:
    try:
        document = json.loads(content)
    except ValueError:
        try:
            document = yaml.load(content, Loader=_LOADER)  # noqa: S506 - a safe loader
        except (yaml.YAMLError, ValueError, RecursionError) as exc:
            raise unsupported() from exc
    except RecursionError as exc:
        raise unsupported() from exc
    if not isinstance(document, dict):
        raise unsupported()
    return document


def download(url: str) -> str:
    if not url.lower().startswith(("http://", "https://")):
        raise AppError(422, "import_download_failed", "Only http and https links are supported")
    try:
        with (
            httpx.Client(timeout=30, follow_redirects=True) as client,
            client.stream("GET", url) as response,
        ):
            response.raise_for_status()
            content = bytearray()
            for chunk in response.iter_bytes():
                content += chunk
                if len(content) > MAX_DOCUMENT:
                    raise AppError(413, "import_download_failed", "The file is larger than 20 MB")
        return content.decode("utf-8-sig")
    except (httpx.HTTPError, httpx.InvalidURL, UnicodeDecodeError) as exc:
        raise AppError(422, "import_download_failed", str(exc)) from exc


def _environment(project_id: str, name: str, variables: list[dict[str, Any]]) -> Environment:
    return Environment(
        project_id=project_id,
        name=name,
        variables=[{"id": new_id(), **variable} for variable in variables],
    )


class PreviewRequest(BaseModel):
    name: str
    method: str
    url: str


class PreviewOut(BaseModel):
    kind: Literal["collection", "environment"]
    name: str
    requests: list[PreviewRequest]
    variables: int
    warnings: list[ImportWarning]


def _read_collection(
    document: dict[str, Any], source_url: str
) -> tuple[str, Any, list[tuple[str, RequestSpec]], list[dict[str, Any]], dict[str, int]]:
    if is_openapi(document):
        api = parse_openapi(document, source_url)
        variables = list(api.variables.values())
        return api.name, api.auth, api.requests, variables, api.warnings
    imported = parse_collection(document)
    return (
        imported.name,
        imported.auth,
        imported.requests,
        imported.variables,
        imported.warnings,
    )


def preview_document(document: dict[str, Any], source_url: str = "") -> PreviewOut:
    """What an import would add, without adding it."""
    if environment_file := parse_environment(document):
        return PreviewOut(
            kind="environment",
            name=environment_file.name,
            requests=[],
            variables=len(environment_file.variables),
            warnings=[],
        )
    name, _, requests, variables, warnings = _read_collection(document, source_url)
    return PreviewOut(
        kind="collection",
        name=name,
        requests=[
            PreviewRequest(name=title, method=spec.method, url=spec.url) for title, spec in requests
        ],
        variables=len(variables),
        warnings=[ImportWarning(code=code, count=count) for code, count in warnings.items()],
    )


def import_document(
    session: Session, project_id: str, document: dict[str, Any], source_url: str = ""
) -> ImportOut:
    if environment_file := parse_environment(document):
        environment = _environment(project_id, environment_file.name, environment_file.variables)
        session.add(environment)
        session.commit()
        return ImportOut(
            collection_id=None,
            collection_name=None,
            requests=0,
            environment_id=environment.id,
            environment_name=environment.name,
            warnings=[],
        )
    name, auth, requests, variables, warnings = _read_collection(document, source_url)
    tree = None if is_openapi(document) else parse_collection(document)
    folder_of = tree.folder_of if tree else {}
    collection = Collection(
        project_id=project_id,
        name=name,
        auth=auth,
        folders=tree.folders if tree else None,
        position=next_collection_position(session, project_id),
        requests=[
            SavedRequest(
                name=title,
                method=spec.method,
                spec=spec.model_dump(),
                position=position,
                folder=folder_of.get(position),
            )
            for position, (title, spec) in enumerate(requests)
        ],
    )
    session.add(collection)
    environment = _environment(project_id, name, variables) if variables else None
    if environment:
        session.add(environment)
    session.commit()
    return ImportOut(
        collection_id=collection.id,
        collection_name=collection.name,
        requests=len(requests),
        environment_id=environment.id if environment else None,
        environment_name=environment.name if environment else None,
        warnings=[ImportWarning(code=code, count=count) for code, count in warnings.items()],
    )
