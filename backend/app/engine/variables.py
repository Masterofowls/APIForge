import json
import random
import re
import time
import uuid
from collections.abc import Callable, Iterable, Mapping
from datetime import UTC, datetime
from urllib.parse import quote, quote_plus

from app.core.errors import AppError

PLACEHOLDER = re.compile(r"\{\{\s*(\$?[\w.-]+)\s*\}\}")
MASK = "***"
# Made at the moment of sending, a new one for every place. The names are those of Postman.
DYNAMIC: dict[str, Callable[[], str]] = {
    "$guid": lambda: str(uuid.uuid4()),
    "$randomUUID": lambda: str(uuid.uuid4()),
    "$timestamp": lambda: str(int(time.time())),
    "$isoTimestamp": lambda: datetime.now(UTC).isoformat(timespec="milliseconds")[:-6] + "Z",
    # Test data, not a secret.
    "$randomInt": lambda: str(random.randint(0, 1000)),  # noqa: S311
}
_SENSITIVE = re.compile(r"token|secret|passw|api[_-]?key|session|auth", re.IGNORECASE)


def is_sensitive(name: str) -> bool:
    """A variable with such a name is stored as a secret."""
    return bool(_SENSITIVE.search(name))


class Variables:
    """Substitutes {{name}} and hides secret values in text that is stored."""

    def __init__(self, values: Mapping[str, str], secrets: Iterable[str] = ()) -> None:
        self._values = dict(values)
        self._missing: set[str] = set()
        self._cyclic: set[str] = set()
        self._masked: list[str] = []
        self._hide(secrets)
        # What requests and their scripts have set; None stands for removed.
        self.changes: dict[str, str | None] = {}

    def _hide(self, secrets: Iterable[str]) -> None:
        variants = set(self._masked)
        for secret in filter(None, secrets):
            variants |= {secret, quote(secret), quote(secret, safe=""), quote_plus(secret)}
            variants |= {json.dumps(secret)[1:-1], json.dumps(secret, ensure_ascii=False)[1:-1]}
        self._masked = sorted(variants, key=len, reverse=True)

    def hide(self, secret: str) -> None:
        self._hide([secret])

    def hide_derived(self, source: str, derived: str) -> None:
        """Hides text that was encoded from a source with a secret inside."""
        if self.mask(source) != source:
            self._hide([derived])

    def set(self, name: str, value: str) -> None:
        self._values[name] = value
        self.changes[name] = value
        if is_sensitive(name):
            self._hide([value])

    def unset(self, name: str) -> None:
        self._values.pop(name, None)
        self.changes[name] = None

    def overlay(self, values: Mapping[str, str]) -> None:
        """Values of one data row: seen by requests, never stored."""
        self._values.update(values)

    def snapshot(self) -> dict[str, str]:
        return dict(self._values)

    def resolve(self, text: str) -> str:
        return self._resolve(text, ())

    def _resolve(self, text: str, stack: tuple[str, ...]) -> str:
        def replace(match: re.Match[str]) -> str:
            name = match.group(1)
            if name in stack:
                self._cyclic.add(name)
            elif name not in self._values:
                if make := DYNAMIC.get(name):
                    return make()
                self._missing.add(name)
            else:
                return self._resolve(self._values[name], (*stack, name))
            return match.group(0)

        return PLACEHOLDER.sub(replace, text)

    def take_problems(self) -> tuple[list[str], list[str]]:
        missing, cyclic = sorted(self._missing), sorted(self._cyclic)
        self._missing.clear()
        self._cyclic.clear()
        return missing, cyclic

    def raise_for_problems(self) -> None:
        missing, cyclic = self.take_problems()
        if cyclic:
            raise AppError(
                422, "cyclic_variables", "Variables refer to each other", {"names": cyclic}
            )
        if missing:
            raise AppError(422, "unknown_variables", "Unknown variables", {"names": missing})

    def mask(self, text: str) -> str:
        for secret in self._masked:
            text = text.replace(secret, MASK)
        return text
