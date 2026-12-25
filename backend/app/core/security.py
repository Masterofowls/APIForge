import secrets
from typing import Annotated

from fastapi import Header, Request

from app.core.errors import AppError

TOKEN_HEADER = "X-APIForge-Token"  # noqa: S105


def require_token(
    request: Request, token: Annotated[str | None, Header(alias=TOKEN_HEADER)] = None
) -> None:
    expected: str = request.app.state.settings.token
    if token is None or not secrets.compare_digest(token.encode(), expected.encode()):
        raise AppError(401, "unauthorized", "Missing or invalid access token")
