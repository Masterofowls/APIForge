"""Long connections: WebSocket, GraphQL subscriptions and streaming gRPC calls."""

import json
import logging
import queue
import threading
import time
import urllib.request
import uuid
from collections import deque
from collections.abc import Callable, Iterator
from http.cookiejar import CookieJar
from typing import Any

from websockets.exceptions import ConnectionClosed, WebSocketException
from websockets.sync.client import connect

from app.core.errors import AppError
from app.engine.network import NetworkSettings, proxy_for, tls_context

logger = logging.getLogger(__name__)

MAX_EVENTS = 1000
MAX_EVENT_TEXT = 512 * 1024
MAX_STREAMS = 20
# A stream nobody reads any more belongs to a page that is gone.
IDLE_SECONDS = 120


class Stream:
    """The messages of one connection, read by the page with long polling."""

    def __init__(self, mask: Callable[[str], str]) -> None:
        self.id = uuid.uuid4().hex
        self.outgoing: queue.Queue[str | None] = queue.Queue(maxsize=1000)
        self.closing = threading.Event()
        self.closed = False
        self.seen = time.monotonic()
        self._mask = mask
        self._events: deque[dict[str, Any]] = deque(maxlen=MAX_EVENTS)
        self._count = 0
        self._changed = threading.Condition()
        self.on_close: Callable[[], None] | None = None

    def add(self, kind: str, text: str = "", event: str = "", id: str = "") -> None:
        with self._changed:
            self._count += 1
            self._events.append(
                {
                    "index": self._count,
                    "kind": kind,
                    "text": self._mask(text)[:MAX_EVENT_TEXT],
                    # The name and the identifier of a server-sent event.
                    "event": self._mask(event),
                    "id": self._mask(id),
                    "time": time.time(),
                }
            )
            self.closed = self.closed or kind == "closed"
            self._changed.notify_all()

    def read(self, after: int, wait: float) -> list[dict[str, Any]]:
        self.seen = time.monotonic()
        with self._changed:
            self._changed.wait_for(lambda: self._count > after or self.closed, timeout=wait)
            return [item for item in self._events if item["index"] > after]

    def send(self, text: str | None) -> None:
        """None ends the sending side of a gRPC call."""
        if self.closed:
            raise AppError(409, "stream_closed", "The connection is closed")
        try:
            self.outgoing.put_nowait(text)
        except queue.Full as exc:
            raise AppError(429, "stream_busy", "Too many messages are waiting") from exc

    def messages(self) -> Iterator[str]:
        while not self.closing.is_set():
            try:
                item = self.outgoing.get(timeout=0.1)
            except queue.Empty:
                continue
            if item is None:
                return
            yield item

    def close(self) -> None:
        self.closing.set()
        if self.on_close:
            self.on_close()


class StreamManager:
    def __init__(self) -> None:
        self._streams: dict[str, Stream] = {}
        self._lock = threading.Lock()

    def start(self, stream: Stream, work: Callable[[Stream], None]) -> None:
        with self._lock:
            now = time.monotonic()
            for key, item in list(self._streams.items()):
                if now - item.seen > IDLE_SECONDS:
                    item.close()
                    del self._streams[key]
            if len(self._streams) >= MAX_STREAMS:
                raise AppError(429, "too_many_streams", "Close other connections first")
            self._streams[stream.id] = stream
        threading.Thread(target=self._run, args=(stream, work), daemon=True).start()

    def _run(self, stream: Stream, work: Callable[[Stream], None]) -> None:
        try:
            work(stream)
        except AppError as exc:
            stream.add("error", f"{exc.message}: {exc.details.get('reason', '')}")
        except (OSError, WebSocketException, ValueError) as exc:
            stream.add("error", str(exc) or type(exc).__name__)
        except Exception as exc:
            logger.exception("Stream stopped unexpectedly")
            stream.add("error", type(exc).__name__)
        finally:
            stream.add("closed")

    def get(self, stream_id: str) -> Stream:
        with self._lock:
            stream = self._streams.get(stream_id)
        if stream is None:
            raise AppError(404, "not_found", "Stream not found")
        return stream

    def remove(self, stream_id: str) -> None:
        with self._lock:
            stream = self._streams.pop(stream_id, None)
        if stream:
            stream.close()

    def shutdown(self) -> None:
        with self._lock:
            streams, self._streams = list(self._streams.values()), {}
        for stream in streams:
            stream.close()


def websocket_url(url: str) -> str:
    if url.startswith("http://"):
        return "ws://" + url[7:]
    if url.startswith("https://"):
        return "wss://" + url[8:]
    return url if "://" in url else f"ws://{url}"


def open_socket(
    url: str,
    headers: list[tuple[str, str]],
    network: NetworkSettings,
    verify: bool,
    jar: CookieJar | None,
    timeout: float,
    subprotocol: str | None = None,
) -> Any:
    url = websocket_url(url)
    skipped = {"host", "connection", "upgrade", "content-type", "content-length"}
    extra = [(k, v) for k, v in headers if k.lower() not in skipped]
    if jar is not None:
        # The jar knows http addresses; a WebSocket shares them.
        probe = urllib.request.Request("http" + url[2:])  # noqa: S310 - never opened
        jar.add_cookie_header(probe)
        if cookie := probe.get_header("Cookie"):
            extra.append(("Cookie", cookie))
    options: dict[str, Any] = {"ssl": tls_context(network, url, verify)} if "wss:" in url else {}
    return connect(
        url,
        additional_headers=extra,
        open_timeout=timeout,
        proxy=proxy_for(network, url),
        max_size=MAX_EVENT_TEXT * 4,
        subprotocols=[subprotocol] if subprotocol else None,
        **options,
    )


def _text(message: str | bytes) -> str:
    return message if isinstance(message, str) else f"<{len(message)} bytes> {message[:200].hex()}"


def run_websocket(stream: Stream, socket: Any) -> None:
    def write() -> None:
        try:
            for text in stream.messages():
                socket.send(text)
                stream.add("sent", text)
        except ConnectionClosed:
            pass
        finally:
            socket.close()

    with socket:
        stream.on_close = socket.close
        stream.add("open")
        writer = threading.Thread(target=write, daemon=True)
        writer.start()
        try:
            while not stream.closing.is_set():
                stream.add("received", _text(socket.recv()))
        except ConnectionClosed as exc:
            if exc.rcvd and exc.rcvd.code not in (1000, 1001):
                stream.add("error", f"{exc.rcvd.code} {exc.rcvd.reason}")
        finally:
            stream.closing.set()


def run_subscription(stream: Stream, socket: Any, payload: dict[str, Any], auth: str) -> None:
    """The graphql-transport-ws protocol."""
    with socket:
        stream.on_close = socket.close
        hello = {"Authorization": auth} if auth else {}
        socket.send(json.dumps({"type": "connection_init", "payload": hello}))
        try:
            while not stream.closing.is_set():
                message = json.loads(socket.recv())
                match message.get("type"):
                    case "connection_ack":
                        stream.add("open")
                        request = {"id": "1", "type": "subscribe", "payload": payload}
                        socket.send(json.dumps(request))
                        stream.add("sent", payload["query"])
                    case "ping":
                        socket.send(json.dumps({"type": "pong"}))
                    case "next":
                        body = json.dumps(message.get("payload"), ensure_ascii=False, indent=2)
                        stream.add("received", body)
                    case "error":
                        stream.add("error", json.dumps(message.get("payload"), ensure_ascii=False))
                        return
                    case "complete":
                        return
        except ConnectionClosed as exc:
            if exc.rcvd and exc.rcvd.code not in (1000, 1001):
                stream.add("error", f"{exc.rcvd.code} {exc.rcvd.reason}")
