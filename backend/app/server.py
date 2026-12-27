"""Entry point of the backend process that the desktop shell starts."""

import json
import logging
import os
import socket
import sys
import threading

import uvicorn
from pydantic import ValidationError

from app import cli
from app.core.command import write_command
from app.core.config import Settings
from app.core.previous import import_previous_data
from app.main import create_app

HOST = "127.0.0.1"
# The names under which the desktop shell passes the settings.
SHELL_VARIABLES = ("PORT", "TOKEN", "DATA_DIR", "ORIGINS")


class BackendServer(uvicorn.Server):
    async def startup(self, sockets: list[socket.socket] | None = None) -> None:
        await super().startup(sockets)
        if self.started and sockets:
            port = sockets[0].getsockname()[1]
            print("APIFORGE_READY " + json.dumps({"port": port}), flush=True)


def _stop_when_stdin_closes(server: uvicorn.Server) -> None:
    while sys.stdin.buffer.read(1024):
        pass
    server.should_exit = True


def _read_shell_variables() -> None:
    for name in SHELL_VARIABLES:
        if f"APP_{name}" in os.environ:
            os.environ[f"APIFORGE_{name}"] = os.environ[f"APP_{name}"]


def main() -> int:
    # The same executable is the `apiforge` command of the terminal.
    if sys.argv[1:2] == ["cli"]:
        return cli.main(sys.argv[2:])
    logging.basicConfig(
        level=logging.INFO,
        stream=sys.stderr,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    # HTTPX logs full URLs, which can contain keys and tokens.
    logging.getLogger("httpx").setLevel(logging.WARNING)
    _read_shell_variables()
    try:
        settings = Settings()
    except ValidationError as exc:
        names = ", ".join(f"APIFORGE_{str(error['loc'][0]).upper()}" for error in exc.errors())
        print(f"Invalid or missing settings: {names}", file=sys.stderr)
        return 2

    listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    listener.bind((HOST, settings.port))
    if settings.database_url is None:
        import_previous_data(settings.data_dir)

    write_command(settings.data_dir / "bin")
    app = create_app(settings)
    config = uvicorn.Config(app, log_config=None, access_log=False, timeout_graceful_shutdown=2)
    server = BackendServer(config)
    app.state.stop = lambda: setattr(server, "should_exit", True)
    if settings.watch_stdin:
        threading.Thread(target=_stop_when_stdin_closes, args=(server,), daemon=True).start()
    server.run(sockets=[listener])
    return 0


if __name__ == "__main__":
    exit_code = main()
    sys.stdout.flush()
    sys.stderr.flush()
    # A request that is still waiting for a remote server must not keep the process alive.
    os._exit(exit_code)
