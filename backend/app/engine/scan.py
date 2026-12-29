"""A quick look for open ports on this computer and in the local network."""

import ipaddress
import socket
from concurrent.futures import ThreadPoolExecutor

import httpx
from pydantic import BaseModel

from app.core.errors import AppError
from app.engine.network import is_local_address

MAX_HOSTS = 256
MAX_PORTS = 100
MAX_CHECKS = 8192
CONNECT_TIMEOUT = 0.5
WORKERS = 128


class OpenPort(BaseModel):
    host: str
    port: int
    # Set when the port answers HTTP.
    scheme: str | None = None
    status: int | None = None
    server: str = ""


def parse_ports(text: str) -> list[int]:
    ports: set[int] = set()
    try:
        for part in filter(None, (item.strip() for item in text.split(","))):
            first, _, last = part.partition("-")
            low, high = int(first), int(last or first)
            if not 1 <= low <= high <= 65535 or high - low >= MAX_PORTS:
                raise ValueError
            ports.update(range(low, high + 1))
    except ValueError:
        ports.clear()
    if not ports or len(ports) > MAX_PORTS:
        raise AppError(422, "invalid_ports", "Write ports as 80, 443, 8000-8010")
    return sorted(ports)


def parse_hosts(target: str) -> list[str]:
    """A host name, an address, or a block such as 192.168.1.0/24. Only local ones."""
    target = target.strip()
    try:
        if "/" in target:
            block = ipaddress.ip_network(target, strict=False)
            if block.num_addresses > MAX_HOSTS:
                raise AppError(422, "scan_too_large", "Use a block of /24 or smaller")
            hosts = [str(item) for item in block.hosts()]
            addresses = hosts
        else:
            hosts = [target.strip("[]")]
            addresses = [str(item[4][0]) for item in socket.getaddrinfo(hosts[0], None)]
    except (ValueError, OSError) as exc:
        raise AppError(422, "invalid_target", "This host was not found") from exc
    if not all(is_local_address(item) for item in addresses):
        raise AppError(422, "target_not_local", "Only local addresses can be scanned")
    return hosts


def _probe(host: str, port: int) -> OpenPort | None:
    try:
        socket.create_connection((host, port), timeout=CONNECT_TIMEOUT).close()
    except OSError:
        return None
    found = OpenPort(host=host, port=port)
    address = f"[{host}]" if ":" in host else host
    for scheme in ("http", "https"):
        try:
            # Only the headers are read: the body of an unknown service has no limit.
            with (
                httpx.Client(verify=False, timeout=1.0, trust_env=False) as client,  # noqa: S501
                client.stream("GET", f"{scheme}://{address}:{port}/") as response,
            ):
                found.scheme, found.status = scheme, response.status_code
                found.server = response.headers.get("server", "")[:200]
            break
        except httpx.HTTPError, httpx.InvalidURL:
            continue
    return found


def scan(target: str, ports: str) -> list[OpenPort]:
    hosts, numbers = parse_hosts(target), parse_ports(ports)
    pairs = [(host, port) for host in hosts for port in numbers]
    if len(pairs) > MAX_CHECKS:
        raise AppError(422, "scan_too_large", "Scan fewer hosts or ports")
    with ThreadPoolExecutor(min(WORKERS, len(pairs))) as pool:
        return [item for item in pool.map(lambda pair: _probe(*pair), pairs) if item]
