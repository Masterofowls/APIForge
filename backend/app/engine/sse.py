"""Server-Sent Events: one answer that the server writes piece by piece."""

import contextlib
import socket
from collections.abc import Iterator
from contextlib import ExitStack
from dataclasses import dataclass
from http.cookiejar import CookieJar

import httpx

from app.engine.executor import PreparedRequest, request_payload
from app.engine.network import NetworkSettings, client_options
from app.engine.streams import MAX_EVENT_TEXT, Stream

# A body that is not a stream of events is shown once, up to this size.
MAX_PLAIN = MAX_EVENT_TEXT


@dataclass
class Event:
    data: str
    event: str
    id: str


def _lines(chunks: Iterator[str]) -> Iterator[str]:
    """Lines of any ending. A line without an end is cut, so memory stays bounded."""
    buffer = ""
    for chunk in chunks:
        buffer += chunk
        # A carriage return at the end may be the first half of a pair.
        held = "\r" if buffer.endswith("\r") else ""
        parts = buffer.removesuffix(held).replace("\r\n", "\n").replace("\r", "\n").split("\n")
        buffer = parts.pop()[:MAX_EVENT_TEXT] + held
        yield from parts
    if buffer.rstrip("\r"):
        yield buffer.rstrip("\r")


def parse(chunks: Iterator[str]) -> Iterator[Event]:
    """The format of the HTML standard, section "Server-sent events"."""
    data: list[str] = []
    name, last_id, size = "", "", 0
    for line in _lines(chunks):
        if not line:
            if data:
                yield Event("\n".join(data), name or "message", last_id)
            data, name, size = [], "", 0
            continue
        field, _, value = line.partition(":")
        value = value.removeprefix(" ")
        if field == "data" and size < MAX_EVENT_TEXT:
            data.append(value)
            size += len(value)
        elif field == "event":
            name = value[:200]
        elif field == "id" and "\0" not in value:
            last_id = value[:500]


def _interrupt(response: httpx.Response) -> None:
    """Wakes the thread that waits for the next event."""
    network_stream = response.extensions.get("network_stream")
    raw = network_stream.get_extra_info("socket") if network_stream else None
    if raw is not None:
        with contextlib.suppress(OSError):
            raw.shutdown(socket.SHUT_RDWR)


def run_events(
    stream: Stream,
    prepared: PreparedRequest,
    network: NetworkSettings,
    verify: bool,
    follow: bool,
    jar: CookieJar | None,
    timeout: float,
    transport: httpx.BaseTransport | None = None,
) -> None:
    options = client_options(network, prepared.url, verify)
    if transport:
        options = {"transport": transport}
    with ExitStack() as stack:
        headers, payload = request_payload(prepared, stack)
        client = stack.enter_context(
            httpx.Client(
                # Between events a server may stay silent for as long as it likes.
                timeout=httpx.Timeout(timeout, read=None),
                follow_redirects=follow,
                cookies=jar,
                **options,
            )
        )
        try:
            with client.stream(
                prepared.method, prepared.url, headers=headers, **payload
            ) as response:
                stream.on_close = lambda: _interrupt(response)
                if stream.closing.is_set():
                    return
                status = f"{response.status_code} {response.reason_phrase}"
                kind = response.headers.get("content-type", "")
                if response.is_error or "text/event-stream" not in kind:
                    body = bytearray()
                    for chunk in response.iter_bytes():
                        body += chunk
                        if len(body) >= MAX_PLAIN:
                            break
                    text = body[:MAX_PLAIN].decode("utf-8", "replace")
                    stream.add("error" if response.is_error else "open", status)
                    stream.add("received", text)
                    return
                stream.add("open", status)
                for item in parse(response.iter_text()):
                    stream.add("received", item.data, event=item.event, id=item.id)
        except httpx.HTTPError as exc:
            # Closing by the user also ends up here.
            if not stream.closing.is_set():
                stream.add("error", str(exc) or type(exc).__name__)
