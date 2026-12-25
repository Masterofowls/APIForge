import secrets
from typing import Annotated

from fastapi import Header, Request

from app.core.errors import AppError

TOKEN_HEADER = "X-APIForge-Token"  # noqa: S105


def require_token(
    request: Request,
    token: Annotated[str | None, Header(alias=TOKEN_HEADER)] = None,
    authorization: Annotated[str | None, Header()] = None,
) -> None:
    expected: str = request.app.state.settings.token
    # The desktop shell sends its own requests with the standard header.
    if token is None and authorization is not None and authorization.startswith("Bearer "):
        token = authorization.removeprefix("Bearer ")
    if token is None or not secrets.compare_digest(token.encode(), expected.encode()):
        raise AppError(401, "unauthorized", "Missing or invalid access token")
