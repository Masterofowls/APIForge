"""Proxy, certificates and a check of the way to a server."""

import ipaddress
import socket
import ssl
import time
from typing import Any, Literal
from urllib.parse import urlsplit
from urllib.request import getproxies

from pydantic import BaseModel, ConfigDict, Field

from app.core.errors import AppError


class ClientCertificate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # A host name, with a port if it is not the usual one; "*.example.com" covers subdomains.
    host: str = Field(min_length=1, max_length=300)
    cert_file: str = Field(min_length=1, max_length=1000)
    key_file: str = Field(default="", max_length=1000)
    passphrase: str = Field(default="", max_length=1000)


class NetworkSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    proxy_mode: Literal["system", "none", "custom"] = "system"
    proxy_url: str = Field(default="", max_length=2000)
    # Host names that go around a custom proxy.
    no_proxy: str = Field(default="localhost,127.0.0.1", max_length=2000)
    ca_file: str = Field(default="", max_length=1000)
    client_certificates: list[ClientCertificate] = Field(default_factory=list, max_length=50)


def _matches(pattern: str, host: str, port: int | None) -> bool:
    name, _, wanted = pattern.strip().lower().partition(":")
    if wanted and wanted != str(port):
        return False
    if name.startswith("*."):
        return host.endswith(name[1:])
    return host == name


def tls_context(settings: NetworkSettings, url: str, verify: bool) -> ssl.SSLContext:
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    port = parts.port or (443 if parts.scheme in ("https", "wss", "grpcs") else 80)
    try:
        context = ssl.create_default_context()
        if settings.ca_file:
            context.load_verify_locations(settings.ca_file)
        if not verify:
            context.check_hostname = False
            context.verify_mode = ssl.CERT_NONE
        for item in settings.client_certificates:
            if _matches(item.host, host, port):
                context.load_cert_chain(
                    item.cert_file, item.key_file or None, item.passphrase or None
                )
                break
    except (OSError, ValueError) as exc:
        raise AppError(
            422, "certificate_unreadable", "A certificate file cannot be used", {"reason": str(exc)}
        ) from exc
    return context


def proxy_for(settings: NetworkSettings, url: str) -> str | None:
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    if settings.proxy_mode == "none":
        return None
    if settings.proxy_mode == "custom":
        skip = [item.strip() for item in settings.no_proxy.split(",") if item.strip()]
        if any(_matches(item, host, parts.port) for item in skip):
            return None
        return settings.proxy_url.strip() or None
    if host in ("localhost", "127.0.0.1", "::1"):
        return None
    scheme = {"ws": "http", "wss": "https"}.get(parts.scheme, parts.scheme)
    return getproxies().get(scheme)


def client_options(settings: NetworkSettings, url: str, verify: bool) -> dict[str, Any]:
    """Arguments of httpx.Client; the environment is read here, not by HTTPX."""
    return {
        "verify": tls_context(settings, url, verify),
        "proxy": proxy_for(settings, url),
        "trust_env": False,
    }


class CheckStep(BaseModel):
    name: Literal["proxy", "dns", "tcp", "tls"]
    ok: bool
    detail: str = ""
    duration_ms: float = 0


def check_connection(settings: NetworkSettings, url: str, timeout: float = 5) -> list[CheckStep]:
    """Walks the way to the server step by step and stops at the first failure."""
    if "://" not in url:
        url = f"http://{url}"
    parts = urlsplit(url)
    try:
        host, port = parts.hostname, parts.port
    except ValueError:
        host, port = None, None
    if not host:
        return [CheckStep(name="dns", ok=False, detail="invalid_url")]
    secure = parts.scheme in ("https", "wss", "grpcs")
    port = port or (443 if secure else 80)
    steps: list[CheckStep] = []
    target, target_port = host, port
    if proxy := proxy_for(settings, url):
        shown = urlsplit(proxy if "://" in proxy else f"http://{proxy}")
        target, target_port = shown.hostname or host, shown.port or 80
        steps.append(CheckStep(name="proxy", ok=True, detail=f"{target}:{target_port}"))

    def step(name: Any, action: Any) -> Any:
        started = time.perf_counter()
        try:
            value, detail = action()
        except (OSError, ValueError) as exc:
            steps.append(CheckStep(name=name, ok=False, detail=str(exc)[:300]))
            raise
        elapsed = round((time.perf_counter() - started) * 1000, 1)
        steps.append(CheckStep(name=name, ok=True, detail=detail, duration_ms=elapsed))
        return value

    def look_up() -> tuple[None, str]:
        found = socket.getaddrinfo(target, target_port, type=socket.SOCK_STREAM)
        return None, ", ".join(sorted({str(item[4][0]) for item in found})[:4])

    def connect() -> tuple[socket.socket, str]:
        connection = socket.create_connection((target, target_port), timeout=timeout)
        return connection, f"{target}:{target_port}"

    try:
        step("dns", look_up)
        with step("tcp", connect) as connection:
            # Through a proxy the handshake happens inside its tunnel and is not checked.
            if secure and not proxy:
                context = tls_context(settings, url, True)

                def handshake() -> tuple[None, str]:
                    with context.wrap_socket(connection, server_hostname=host) as wrapped:
                        return None, wrapped.version() or ""

                step("tls", handshake)
    except OSError, ValueError:
        pass
    return steps


LOCAL_SUFFIXES = (".localhost", ".local", ".lan", ".internal", ".test", ".home.arpa")


def is_local_address(address: str) -> bool:
    ip = ipaddress.ip_address(address.split("%")[0])
    return ip.is_private or ip.is_loopback or ip.is_link_local


def is_local(url: str) -> bool:
    """Whether the request stays on this computer or in the local network."""
    host = (urlsplit(url).hostname or "").lower()
    if not host:
        return False
    try:
        found = socket.getaddrinfo(host, None)
    except OSError:
        # A short name or a local zone fails on its own if it does not exist.
        return "." not in host or host.endswith(LOCAL_SUFFIXES)
    return all(is_local_address(str(item[4][0])) for item in found)
