from pathlib import Path

import httpx
from pydantic import BaseModel

from app.core.errors import AppError
from app.engine.codegen import GENERATORS, describe
from app.engine.executor import USER_AGENT, FileLookup, LocalFile, PreparedRequest, prepare
from app.engine.spec import RequestSpec
from app.engine.variables import Variables

MAX_PREVIEW_BODY = 256 * 1024


class PreviewPart(BaseModel):
    name: str
    value: str | None
    file: str | None


class PreviewOut(BaseModel):
    method: str
    url: str
    headers: list[tuple[str, str]]
    body: str | None
    file: str | None
    parts: list[PreviewPart] | None
    truncated: bool
    missing_variables: list[str]
    cyclic_variables: list[str]
    has_secrets: bool
    code: dict[str, str]


def _sent_headers(prepared: PreparedRequest) -> list[tuple[str, str]]:
    """The headers of the request together with those that HTTPX adds itself."""
    headers = list(prepared.headers)
    if all(name.lower() != "user-agent" for name, _ in headers):
        headers.insert(0, ("User-Agent", USER_AGENT))
    encoded = [(name.encode(), value.encode()) for name, value in headers]
    try:
        with httpx.Client(verify=False) as client:  # noqa: S501 - nothing is sent
            request = client.build_request(
                prepared.method, prepared.url, headers=encoded, content=prepared.content
            )
    except httpx.InvalidURL, ValueError:
        return headers
    result = [
        (name.decode(), value.decode(errors="replace")) for name, value in request.headers.raw
    ]
    if prepared.parts:
        result.append(("Content-Type", "multipart/form-data"))
    return result


def build_preview(
    spec: RequestSpec, variables: Variables, find_file: FileLookup, *, show_secrets: bool
) -> PreviewOut:
    names = {item.file_id: item.file_name for item in [spec.body, *spec.body.fields]}

    def find_or_name(file_id: str) -> LocalFile:
        try:
            return find_file(file_id)
        except AppError:
            name = names.get(file_id) or "file"
            return LocalFile(path=Path(), name=name, content_type="application/octet-stream")

    prepared = prepare(spec, variables, find_or_name, strict=False)
    missing, cyclic = variables.take_problems()

    def show(text: str) -> str:
        return text if show_secrets else variables.mask(text)

    shown = describe(prepared, spec.options, show)
    open_code = describe(prepared, spec.options, lambda text: text)
    hidden_code = describe(prepared, spec.options, variables.mask)
    return PreviewOut(
        method=shown.method,
        url=shown.url,
        headers=[(show(name), show(value)) for name, value in _sent_headers(prepared)],
        body=None if shown.text is None else shown.text[:MAX_PREVIEW_BODY],
        file=shown.file,
        parts=None
        if shown.parts is None
        else [PreviewPart(name=name, value=value, file=file) for name, value, file in shown.parts],
        truncated=len(shown.text or "") > MAX_PREVIEW_BODY,
        missing_variables=missing,
        cyclic_variables=cyclic,
        has_secrets=open_code != hidden_code,
        code={name: generate(shown) for name, generate in GENERATORS.items()},
    )
