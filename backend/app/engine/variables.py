import json
import re
from collections.abc import Iterable, Mapping
from urllib.parse import quote, quote_plus

from app.core.errors import AppError

PLACEHOLDER = re.compile(r"\{\{\s*([\w.-]+)\s*\}\}")
MASK = "***"


class Variables:
    """Substitutes {{name}} and hides secret values in text that is stored."""

    def __init__(self, values: Mapping[str, str], secrets: Iterable[str] = ()) -> None:
        self._values = values
        self._missing: set[str] = set()
        self._cyclic: set[str] = set()
        self._masked: list[str] = []
        self._hide(secrets)

    def _hide(self, secrets: Iterable[str]) -> None:
        variants = set(self._masked)
        for secret in filter(None, secrets):
            variants |= {secret, quote(secret), quote(secret, safe=""), quote_plus(secret)}
            variants |= {json.dumps(secret)[1:-1], json.dumps(secret, ensure_ascii=False)[1:-1]}
        self._masked = sorted(variants, key=len, reverse=True)

    def hide_derived(self, source: str, derived: str) -> None:
        """Hides text that was encoded from a source with a secret inside."""
        if self.mask(source) != source:
            self._hide([derived])

    def resolve(self, text: str) -> str:
        return self._resolve(text, ())

    def _resolve(self, text: str, stack: tuple[str, ...]) -> str:
        def replace(match: re.Match[str]) -> str:
            name = match.group(1)
            if name in stack:
                self._cyclic.add(name)
            elif name not in self._values:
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
