import json
import threading
import time
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app

TOKEN = "test-token-1234567890"


class EchoHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args: Any) -> None:
        pass

    def _reply(self, status: int, body: bytes, content_type: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _handle(self) -> None:
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        path = self.path.partition("?")[0]
        self.server.seen.append(self.path)
        if path == "/slow":
            time.sleep(0.4)
        if path == "/empty":
            self._reply(200, b"", "text/plain")
        elif path == "/binary":
            self._reply(200, b"\x89PNG\xff\xfe", "image/png")
        elif path == "/huge":
            self._reply(200, b"a" * (5 * 1024 * 1024 + 10), "text/plain")
        elif path == "/missing":
            self._reply(404, b"{}", "application/json")
        elif path == "/endless":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Connection", "close")
            self.end_headers()
            try:
                for _ in range(100):
                    self.wfile.write(b"data: tick\n\n")
                    self.wfile.flush()
                    time.sleep(0.02)
            except OSError:
                pass
        else:
            echo = {
                "method": self.command,
                "path": self.path,
                "headers": {key.lower(): value for key, value in self.headers.items()},
                "body": body.decode(errors="replace"),
                "active": True,
                "items": [{"id": 1}, {"id": 2}],
            }
            self._reply(200, json.dumps(echo).encode(), "application/json")

    do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = _handle


@pytest.fixture(scope="session")
def echo_server() -> Iterator[ThreadingHTTPServer]:
    server = ThreadingHTTPServer(("127.0.0.1", 0), EchoHandler)
    server.daemon_threads = True
    server.seen = []
    threading.Thread(target=server.serve_forever, args=(0.05,), daemon=True).start()
    yield server
    server.shutdown()


@pytest.fixture
def echo_url(echo_server: ThreadingHTTPServer) -> str:
    echo_server.seen.clear()
    return f"http://127.0.0.1:{echo_server.server_port}"


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(token=TOKEN, data_dir=tmp_path / "data")


@pytest.fixture
def client(settings: Settings) -> Iterator[TestClient]:
    headers = {"X-APIForge-Token": TOKEN}
    with TestClient(create_app(settings), base_url="http://127.0.0.1", headers=headers) as test:
        yield test


@pytest.fixture
def project(client: TestClient) -> str:
    return client.post("/api/projects", json={"name": "Магазин"}).json()["id"]


@pytest.fixture
def collection(client: TestClient, project: str) -> str:
    data = {"project_id": project, "name": "Заказы"}
    return client.post("/api/collections", json=data).json()["id"]


@pytest.fixture
def add_request(client: TestClient, collection: str):
    def add(name: str, **spec: Any) -> dict[str, Any]:
        data = {"collection_id": collection, "name": name, "spec": spec}
        response = client.post("/api/requests", json=data)
        assert response.status_code == 201, response.text
        return response.json()

    return add
