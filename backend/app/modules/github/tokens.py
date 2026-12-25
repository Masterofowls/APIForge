"""The GitHub token is kept in the credential store of the system, never in the database."""

import contextlib
from collections.abc import Callable
from typing import Protocol

import keyring
from keyring.errors import KeyringError, PasswordDeleteError

from app.core.errors import AppError

SERVICE = "APIForge GitHub"


class TokenStore(Protocol):
    def get(self) -> str | None: ...

    def set(self, token: str) -> None: ...

    def delete(self) -> None: ...


class KeyringTokens:
    def __init__(self, account: str) -> None:
        # One entry for each data folder: a test copy does not see the real sign-in.
        self.account = account

    def _call[T](self, action: Callable[[], T]) -> T:
        try:
            return action()
        except KeyringError as exc:
            raise AppError(500, "github_no_keyring", "No credential store") from exc

    def get(self) -> str | None:
        return self._call(lambda: keyring.get_password(SERVICE, self.account))

    def set(self, token: str) -> None:
        self._call(lambda: keyring.set_password(SERVICE, self.account, token))

    def delete(self) -> None:
        def remove() -> None:
            with contextlib.suppress(PasswordDeleteError):
                keyring.delete_password(SERVICE, self.account)

        self._call(remove)
