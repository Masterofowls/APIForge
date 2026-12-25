import json
import os
import subprocess
import sys
from pathlib import Path

import httpx

BACKEND = Path(__file__).parent.parent


def test_process_reports_port_and_stops_with_its_parent(tmp_path):
    environment = os.environ | {
        "APIFORGE_TOKEN": "process-token-12345",
        "APIFORGE_DATA_DIR": str(tmp_path),
        "APIFORGE_WATCH_STDIN": "1",
    }
    process = subprocess.Popen(
        [sys.executable, "-m", "app.server"],
        cwd=BACKEND,
        env=environment,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    )
    try:
        marker, _, payload = process.stdout.readline().decode().partition(" ")
        assert marker == "APIFORGE_READY"
        url = f"http://127.0.0.1:{json.loads(payload)['port']}/api"
        assert httpx.get(f"{url}/health").status_code == 200
        assert httpx.get(f"{url}/projects").status_code == 401
        process.stdin.close()
        assert process.wait(timeout=10) == 0
    finally:
        process.kill()
        process.stdout.close()


def test_missing_settings_are_named(tmp_path):
    environment = {k: v for k, v in os.environ.items() if not k.startswith("APIFORGE_")}
    result = subprocess.run(
        [sys.executable, "-m", "app.server"], cwd=BACKEND, env=environment, capture_output=True
    )
    assert result.returncode == 2
    assert b"APIFORGE_TOKEN" in result.stderr


def test_process_takes_the_shell_variables_and_stops_on_request(tmp_path):
    environment = {k: v for k, v in os.environ.items() if not k.startswith("APIFORGE_")} | {
        "APP_TOKEN": "process-token-12345",
        "APP_DATA_DIR": str(tmp_path),
        "APP_PORT": "0",
    }
    process = subprocess.Popen(
        [sys.executable, "-m", "app.server"],
        cwd=BACKEND,
        env=environment,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    )
    try:
        payload = process.stdout.readline().decode().partition(" ")[2]
        url = f"http://127.0.0.1:{json.loads(payload)['port']}/api"
        headers = {"Authorization": "Bearer process-token-12345"}
        assert httpx.post(f"{url}/shutdown", headers=headers).status_code == 202
        assert process.wait(timeout=10) == 0
    finally:
        process.kill()
        process.stdout.close()
