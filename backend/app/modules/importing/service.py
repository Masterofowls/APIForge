import json
from typing import Any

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
    requests: list[tuple[str, RequestSpec]]
    if is_openapi(document):
        api = parse_openapi(document, source_url)
        name, auth, requests, warnings = api.name, api.auth, api.requests, api.warnings
        variables = list(api.variables.values())
    else:
        imported = parse_collection(document)
        name, auth, requests, warnings = (
            imported.name,
            imported.auth,
            imported.requests,
            imported.warnings,
        )
        variables = imported.variables
    collection = Collection(
        project_id=project_id,
        name=name,
        auth=auth,
        position=next_collection_position(session, project_id),
        requests=[
            SavedRequest(name=title, method=spec.method, spec=spec.model_dump(), position=position)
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
