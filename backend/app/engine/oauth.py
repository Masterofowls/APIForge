"""OAuth 2.0 token requests (RFC 6749) and PKCE (RFC 7636)."""

import base64
import hashlib
import secrets
import threading
import time
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlencode, urlsplit

import httpx

from app.core.errors import AppError
from app.engine.network import NetworkSettings, client_options
from app.engine.spec import Auth

LOGIN_TIMEOUT_SECONDS = 300


@dataclass
class Token:
    access_token: str
    refresh_token: str = ""
    expires_in: int | None = None


def _failed(reason: str) -> AppError:
    return AppError(422, "oauth_failed", "The token request failed", {"reason": reason[:300]})


def request_token(auth: Auth, fields: dict[str, str], network: NetworkSettings) -> Token:
    """`auth` has its variables already filled in."""
    fields = {key: value for key, value in fields.items() if value}
    if auth.scope and fields.get("grant_type") != "authorization_code":
        fields["scope"] = auth.scope
    basic = None
    if auth.client_secret:
        basic = httpx.BasicAuth(auth.client_id, auth.client_secret)
    else:
        fields["client_id"] = auth.client_id
    try:
        with httpx.Client(timeout=30, **client_options(network, auth.token_url, True)) as client:
            response = client.post(
                auth.token_url,
                data=fields,
                auth=basic or httpx.USE_CLIENT_DEFAULT,
                headers={"Accept": "application/json"},
            )
        payload = response.json()
    except (httpx.HTTPError, httpx.InvalidURL, ValueError) as exc:
        raise _failed(str(exc) or type(exc).__name__) from exc
    if not isinstance(payload, dict) or not isinstance(payload.get("access_token"), str):
        error = payload.get("error_description") or payload.get("error") if payload else None
        raise _failed(str(error or f"HTTP {response.status_code}"))
    expires = payload.get("expires_in")
    return Token(
        access_token=payload["access_token"],
        refresh_token=str(payload.get("refresh_token") or ""),
        expires_in=int(expires) if isinstance(expires, int | float | str) and expires else None,
    )


def grant_fields(auth: Auth) -> dict[str, str]:
    """The grants that need no browser."""
    if auth.refresh_token:
        return {"grant_type": "refresh_token", "refresh_token": auth.refresh_token}
    if auth.grant == "password":
        return {"grant_type": "password", "username": auth.username, "password": auth.password}
    if auth.grant == "client_credentials":
        return {"grant_type": "client_credentials"}
    raise _failed("Sign in first: this grant needs the browser")


class TokenCache:
    """Keeps tokens of automatic grants until shortly before they expire."""

    def __init__(self) -> None:
        self._items: dict[str, tuple[str, float]] = {}
        self._lock = threading.Lock()

    def get(self, auth: Auth, network: NetworkSettings) -> str:
        key = hashlib.sha256(auth.model_dump_json().encode()).hexdigest()
        with self._lock:
            token, until = self._items.get(key, ("", 0.0))
        if token and time.monotonic() < until:
            return token
        fresh = request_token(auth, grant_fields(auth), network)
        lifetime = max((fresh.expires_in or 300) - 30, 0)
        with self._lock:
            self._items[key] = (fresh.access_token, time.monotonic() + lifetime)
        return fresh.access_token


class BrowserLogin:
    """Authorization code with PKCE: a short-lived listener on the loopback address."""

    def __init__(self, auth: Auth, network: NetworkSettings) -> None:
        self.auth = auth
        self.network = network
        self.token: Token | None = None
        self.error = ""
        self.done = threading.Event()
        self.state = secrets.token_urlsafe(24)
        self.verifier = secrets.token_urlsafe(64)
        login = self

        class Callback(BaseHTTPRequestHandler):
            def log_message(self, *args: object) -> None:
                pass

            def do_GET(self) -> None:
                login._receive(self)

        try:
            self._server = HTTPServer(("127.0.0.1", auth.redirect_port), Callback)
        except OSError as exc:
            raise _failed(f"Port {auth.redirect_port} is busy") from exc
        self.redirect_uri = f"http://127.0.0.1:{self._server.server_port}/callback"
        challenge = base64.urlsafe_b64encode(hashlib.sha256(self.verifier.encode()).digest())
        query = {
            "response_type": "code",
            "client_id": auth.client_id,
            "redirect_uri": self.redirect_uri,
            "state": self.state,
            "code_challenge": challenge.rstrip(b"=").decode(),
            "code_challenge_method": "S256",
        }
        if auth.scope:
            query["scope"] = auth.scope
        separator = "&" if "?" in auth.auth_url else "?"
        self.url = f"{auth.auth_url}{separator}{urlencode(query)}"
        threading.Thread(target=self._wait, daemon=True).start()

    def _wait(self) -> None:
        deadline = time.monotonic() + LOGIN_TIMEOUT_SECONDS
        self._server.timeout = 0.5
        while not self.done.is_set() and time.monotonic() < deadline:
            self._server.handle_request()
        if not self.done.is_set():
            self.error = "timeout"
            self.done.set()
        self._server.server_close()

    def cancel(self) -> None:
        if not self.done.is_set():
            self.error = "cancelled"
            self.done.set()

    def _receive(self, handler: BaseHTTPRequestHandler) -> None:
        parts = urlsplit(handler.path)
        query = {key: values[0] for key, values in parse_qs(parts.query).items()}
        # Anything without the right state is not the answer to this login.
        if parts.path != "/callback" or query.get("state") != self.state:
            handler.send_error(404)
            return
        try:
            if "code" not in query:
                raise _failed(query.get("error_description") or query.get("error", "no code"))
            self.token = request_token(
                self.auth,
                {
                    "grant_type": "authorization_code",
                    "code": query["code"],
                    "redirect_uri": self.redirect_uri,
                    "code_verifier": self.verifier,
                },
                self.network,
            )
        except AppError as exc:
            self.error = str(exc.details.get("reason", exc.message))
        body = b"<!doctype html><meta charset=utf-8><title>APIForge</title>"
        body += (
            b"<p>Sign-in failed. Return to APIForge.</p>"
            if self.error
            else b"<p>Signed in. You can close this tab and return to APIForge.</p>"
        )
        handler.send_response(200)
        handler.send_header("Content-Type", "text/html; charset=utf-8")
        handler.send_header("Content-Length", str(len(body)))
        handler.end_headers()
        handler.wfile.write(body)
        self.done.set()
