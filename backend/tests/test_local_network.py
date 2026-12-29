from unittest.mock import ANY

import pytest

from app.core.errors import AppError
from app.engine.network import is_local
from app.engine.scan import parse_hosts, parse_ports


@pytest.mark.parametrize(
    ("url", "local"),
    [
        ("http://127.0.0.1:8000/x", True),
        ("http://192.168.1.10", True),
        ("http://[::1]/", True),
        ("http://8.8.8.8/", False),
        ("http://printer.invalid.local/", True),
        ("http://nothing.invalid/", False),
        ("not a url", False),
    ],
)
def test_is_local(url, local):
    assert is_local(url) is local


def test_parse_ports():
    assert parse_ports("443, 80,8000-8002,80") == [80, 443, 8000, 8001, 8002]


@pytest.mark.parametrize("text", ["", "0", "70000", "9-1", "http", "1-200"])
def test_parse_ports_rejects(text):
    with pytest.raises(AppError):
        parse_ports(text)


@pytest.mark.parametrize("target", ["8.8.8.8", "8.8.8.0/24", "10.0.0.0/16", "nothing.invalid"])
def test_only_local_targets(target):
    with pytest.raises(AppError):
        parse_hosts(target)


def test_block_of_addresses():
    assert parse_hosts("192.168.1.0/30") == ["192.168.1.1", "192.168.1.2"]


def test_scan_finds_a_server(client, echo_url):
    port = echo_url.rsplit(":", 1)[1]
    response = client.post("/api/network/scan", json={"target": "127.0.0.1", "ports": port})
    assert response.status_code == 200
    assert response.json() == [
        {"host": "127.0.0.1", "port": int(port), "scheme": "http", "status": 200, "server": ANY}
    ]


def test_scan_refuses_public_hosts(client):
    response = client.post("/api/network/scan", json={"target": "8.8.8.8", "ports": "80"})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "target_not_local"


def test_offline_blocks_public_addresses(client, project, echo_url):
    assert client.put("/api/network/offline", json={"offline": True}).status_code == 204

    def send(url):
        body = {"project_id": project, "spec": {"url": url}}
        return client.post("/api/execute", json=body).json()

    assert send("http://8.8.8.8/")["error"]["code"] == "offline"
    assert send(echo_url)["status_code"] == 200
