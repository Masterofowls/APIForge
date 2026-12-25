"""Calls to GitHub. Only these hosts receive the token."""

from typing import Any

import httpx

from app.core.errors import AppError

API = "https://api.github.com"
WEB = "https://github.com"


class GitHub:
    def __init__(self, token: str | None = None, transport: httpx.BaseTransport | None = None):
        self.token = token
        self.transport = transport

    def _send(self, method: str, url: str, **options: Any) -> httpx.Response:
        headers = {"User-Agent": "APIForge", "Accept": "application/vnd.github+json"}
        headers |= options.pop("headers", {})
        if self.token and url.startswith(API + "/"):
            headers["Authorization"] = f"Bearer {self.token}"
            headers["X-GitHub-Api-Version"] = "2022-11-28"
        try:
            with httpx.Client(timeout=30, transport=self.transport) as client:
                response = client.request(method, url, headers=headers, **options)
        except httpx.HTTPError as exc:
            raise AppError(502, "github_unreachable", "GitHub does not answer") from exc
        if response.status_code == 401:
            raise AppError(409, "github_not_connected", "Sign in to GitHub again")
        if response.status_code in (403, 429):
            raise AppError(403, "github_denied", "GitHub refused the request")
        if response.status_code == 404:
            raise AppError(404, "github_not_found", "GitHub has no such address")
        if response.is_error:
            raise AppError(502, "github_failed", f"GitHub answered {response.status_code}")
        return response

    def api(self, method: str, path: str, **options: Any) -> httpx.Response:
        return self._send(method, API + path, **options)

    def form(self, path: str, data: dict[str, str]) -> dict[str, Any]:
        """The sign-in endpoints of github.com."""
        headers = {"Accept": "application/json"}
        return self._send("POST", WEB + path, data=data, headers=headers).json()

    def public(self, url: str) -> bytes:
        return self._send("GET", url, headers={"Accept": "*/*"}).content
