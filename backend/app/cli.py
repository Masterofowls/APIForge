"""The `apiforge` command of the built-in terminal: a client of the running backend."""

import argparse
import json
import os
import sys
import time
from pathlib import Path
from typing import Any

import httpx

URL_VARIABLE = "APIFORGE_CLI_URL"
TOKEN_VARIABLE = "APIFORGE_CLI_TOKEN"  # noqa: S105 - a name, not a secret
POLL_SECONDS = 0.3


class CliError(Exception):
    pass


class Api:
    def __init__(self, client: httpx.Client) -> None:
        self.client = client

    def call(self, method: str, path: str, body: Any = None) -> Any:
        try:
            response = self.client.request(method, f"/api{path}", json=body)
        except httpx.HTTPError as error:
            raise CliError("APIForge does not answer. Is the app still running?") from error
        if response.is_success:
            return response.json() if response.content else None
        try:
            details = response.json()["error"]
            raise CliError(f"{details['code']}: {details['message']}")
        except ValueError, KeyError:
            raise CliError(f"APIForge answered with status {response.status_code}") from None


def _one(items: list[dict[str, Any]], name: str, kind: str) -> dict[str, Any]:
    found = [item for item in items if name in (item["name"], item["id"])]
    if not found:
        found = [item for item in items if item["name"].casefold() == name.casefold()]
    if len(found) == 1:
        return found[0]
    reason = "Several" if found else "No"
    known = ", ".join(sorted(item["name"] for item in items)) or "none"
    raise CliError(f"{reason} {kind} named «{name}». Known: {known}")


def _project(api: Api, name: str | None) -> dict[str, Any]:
    projects = api.call("GET", "/projects")
    if name:
        return _one(projects, name, "project")
    if len(projects) == 1:
        return projects[0]
    known = ", ".join(item["name"] for item in projects) or "none"
    raise CliError(f"Choose a project with --project. Known: {known}")


def _environment(api: Api, project: dict[str, Any], name: str | None) -> str | None:
    if not name:
        return None
    found = api.call("GET", f"/projects/{project['id']}/environments")
    return _one(found, name, "environment")["id"]


def _path(request: dict[str, Any]) -> str:
    return "/".join(part for part in (request["folder"], request["name"]) if part)


def _requests(api: Api, project: dict[str, Any]) -> list[dict[str, Any]]:
    """Every request under the name `Collection/folder/name`."""
    return [
        {**request, "name": f"{collection['name']}/{_path(request)}", "short": request["name"]}
        for collection in api.call("GET", f"/projects/{project['id']}/collections")
        for request in collection["requests"]
    ]


def _find_request(api: Api, project: dict[str, Any], name: str) -> dict[str, Any]:
    requests = _requests(api, project)
    short = [item for item in requests if item["short"] == name]
    return short[0] if len(short) == 1 else _one(requests, name, "request")


def _check(item: dict[str, Any]) -> str:
    """One line about a check: its name, and why it did not pass."""
    if item["type"] == "script":
        parts = [item["target"]]
    else:
        parts = [item["type"], item["target"], item["operator"], item["expected"]]
    if not item["passed"]:
        got = item["actual"]
        parts.append(f"({item['problem'] or f'got {got}'})")
    return " ".join(part for part in parts if part)


def _show(result: dict[str, Any], args: argparse.Namespace) -> int:
    failed = [item for item in result["assertions"] if not item["passed"]]
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        if not args.body_only:
            status = f"{result['status_code']} {result['reason']}".strip()
            print(f"{status}  {result['duration_ms']:.0f} ms", file=sys.stderr)
            for line in result.get("console") or []:
                print(f"  {line}", file=sys.stderr)
            for item in result["assertions"]:
                mark = "ok  " if item["passed"] else "FAIL"
                print(f"  {mark} {_check(item)}", file=sys.stderr)
        if result["body_encoding"] == "base64":
            print("The body is binary. Use --json to get it as base64.", file=sys.stderr)
        elif result["body"]:
            print(result["body"])
    error = result.get("error")
    if error:
        print(f"{error['code']}: {error['message']}", file=sys.stderr)
    bad_status = args.fail and result["status_code"] >= 400
    return 1 if error or failed or bad_status else 0


def _execute(
    api: Api,
    args: argparse.Namespace,
    project: dict[str, Any],
    spec: dict[str, Any],
    collection_id: str | None = None,
    name: str = "",
) -> int:
    result = api.call(
        "POST",
        "/execute",
        {
            "project_id": project["id"],
            "environment_id": _environment(api, project, args.env),
            "collection_id": collection_id,
            "request_name": name,
            "spec": spec,
        },
    )
    return _show(result, args)


def projects(api: Api, args: argparse.Namespace) -> int:
    for item in api.call("GET", "/projects"):
        print(item["name"])
    return 0


def list_requests(api: Api, args: argparse.Namespace) -> int:
    for item in _requests(api, _project(api, args.project)):
        print(f"{item['method']:<7} {item['name']}")
    return 0


def environments(api: Api, args: argparse.Namespace) -> int:
    project = _project(api, args.project)
    for item in api.call("GET", f"/projects/{project['id']}/environments"):
        print(item["name"])
    return 0


def send(api: Api, args: argparse.Namespace) -> int:
    project = _project(api, args.project)
    found = _find_request(api, project, args.name)
    request = api.call("GET", f"/requests/{found['id']}")
    return _execute(api, args, project, request["spec"], request["collection_id"], request["name"])


def request(api: Api, args: argparse.Namespace) -> int:
    headers = []
    for header in args.header:
        key, colon, value = header.partition(":")
        if not colon:
            raise CliError(f"A header is written as «Name: value», not «{header}»")
        headers.append({"key": key.strip(), "value": value.strip(), "enabled": True})
    spec: dict[str, Any] = {"method": args.method, "url": args.url, "headers": headers}
    if args.data is not None:
        try:
            json.loads(args.data)
            mode = "json"
        except ValueError:
            mode = "text"
        spec["body"] = {"mode": mode, "text": args.data}
    return _execute(api, args, _project(api, args.project), spec)


def run(api: Api, args: argparse.Namespace) -> int:
    project = _project(api, args.project)
    collections = api.call("GET", f"/projects/{project['id']}/collections")
    collection = _one(collections, args.collection, "collection")
    body: dict[str, Any] = {"environment_id": _environment(api, project, args.env)}
    if args.data:
        try:
            body["data"] = Path(args.data).read_text(encoding="utf-8-sig")
        except (OSError, UnicodeDecodeError) as error:
            raise CliError(f"Cannot read {args.data}: {error}") from error
        body["data_format"] = "json" if args.data.lower().endswith(".json") else "csv"
    started = api.call("POST", f"/collections/{collection['id']}/runs", body)
    try:
        while (detail := api.call("GET", f"/runs/{started['id']}"))["status"] == "running":
            time.sleep(POLL_SECONDS)
    except KeyboardInterrupt:
        api.call("POST", f"/runs/{started['id']}/cancel")
        raise
    if args.json:
        print(json.dumps(detail, ensure_ascii=False, indent=2))
    else:
        for item in detail["results"]:
            row = f"#{item['iteration']} " if item["iteration"] else ""
            mark = "ok  " if item["passed"] else "FAIL"
            code = item["status_code"] or "-"
            print(f"{mark} {row}{item['request_name']}  {code}  {item['duration_ms']:.0f} ms")
            if item["error"]:
                print(f"     {item['error']['code']}: {item['error']['message']}")
        print(f"{detail['status']}: {detail['passed']} passed, {detail['failed']} failed")
    return 0 if detail["status"] == "passed" else 1


def parser() -> argparse.ArgumentParser:
    root = argparse.ArgumentParser(prog="apiforge", description="APIForge in the terminal")
    commands = root.add_subparsers(dest="command", required=True)

    def command(name: str, action: Any, help_text: str) -> argparse.ArgumentParser:
        added = commands.add_parser(name, help=help_text, description=help_text)
        added.set_defaults(action=action)
        if name != "projects":
            added.add_argument("-p", "--project", help="project name")
        return added

    def response_options(target: argparse.ArgumentParser) -> None:
        target.add_argument("-e", "--env", help="environment name")
        output = target.add_mutually_exclusive_group()
        output.add_argument("--json", action="store_true", help="print the whole result as JSON")
        output.add_argument("--body-only", action="store_true", help="print only the body")
        target.add_argument("--fail", action="store_true", help="exit with 1 on a status of 400+")

    command("projects", projects, "list projects")
    command("list", list_requests, "list saved requests")
    command("envs", environments, "list environments")

    saved = command("send", send, "send a saved request")
    saved.add_argument("name", help="request name or Collection/folder/name")
    response_options(saved)

    direct = command("request", request, "send a request written on the command line")
    direct.add_argument("method")
    direct.add_argument("url")
    direct.add_argument("-H", "--header", action="append", default=[], help="«Name: value»")
    direct.add_argument("-d", "--data", help="body text")
    response_options(direct)

    runner = command("run", run, "run a collection with its checks")
    runner.add_argument("collection")
    runner.add_argument("-e", "--env", help="environment name")
    runner.add_argument("--data", help="CSV or JSON file, one pass per row")
    runner.add_argument("--json", action="store_true", help="print the whole result as JSON")
    return root


def main(argv: list[str], client: httpx.Client | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="replace")
    args = parser().parse_args(argv)
    if client is not None:
        return _dispatch(args, client)
    url, token = os.environ.get(URL_VARIABLE), os.environ.get(TOKEN_VARIABLE)
    if not url or not token:
        print("Run apiforge in the terminal panel of the APIForge app.", file=sys.stderr)
        return 2
    with httpx.Client(
        base_url=url,
        headers={"Authorization": f"Bearer {token}"},
        # The backend is on this computer: a system proxy cannot reach it.
        trust_env=False,
        # A request may wait long for its remote server.
        timeout=httpx.Timeout(600, connect=5),
    ) as own:
        return _dispatch(args, own)


def _dispatch(args: argparse.Namespace, client: httpx.Client) -> int:
    try:
        return args.action(Api(client), args)
    except CliError as error:
        print(error, file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        return 130
