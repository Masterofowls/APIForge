"""Keeps the data the same on several computers through a private gist."""

import base64
import json
import threading
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.database.models import Setting, StoredFile, new_id
from app.modules.github.client import GitHub
from app.modules.github.service import GIST_PAGES, MAX_GIST
from app.modules.sync import snapshot
from app.modules.sync.merge import Entities, digest, merge

GIST_FILE = "apiforge-sync.json"
GIST_NAME = "APIForge sync"
STATE = "sync"
# A sync that another one has overtaken starts over this many times.
ATTEMPTS = 3

lock = threading.Lock()


@dataclass
class Outcome:
    received: int
    sent: int
    conflicts: int
    url: str
    synced_at: str


def read_state(session: Session) -> dict[str, Any]:
    stored = session.get(Setting, STATE)
    return dict(stored.value) if stored else {}


def write_state(session: Session, state: dict[str, Any]) -> None:
    stored = session.get(Setting, STATE)
    if stored:
        stored.value = state
    else:
        session.add(Setting(key=STATE, value=state))
    session.commit()


def _invalid() -> AppError:
    return AppError(422, "invalid_sync", "The shared copy on GitHub cannot be read")


def find_gist(github: GitHub) -> dict[str, Any] | None:
    for page in range(1, GIST_PAGES + 1):
        items = github.api("GET", "/gists", params={"per_page": 100, "page": page}).json()
        for gist in items:
            if gist.get("description") == GIST_NAME and GIST_FILE in gist.get("files", {}):
                return gist
        if len(items) < 100:
            break
    return None


def _download(github: GitHub, gist_id: str) -> tuple[dict[str, Any], str]:
    gist = github.api("GET", f"/gists/{gist_id}").json()
    file = gist["files"][GIST_FILE]
    content = file.get("content") or ""
    if file.get("truncated"):
        url = file.get("raw_url", "")
        if urlsplit(url).hostname != "gist.githubusercontent.com" or file.get("size", 0) > MAX_GIST:
            raise AppError(413, "github_backup_too_large", "The copy is larger than 10 MB")
        content = github.public(url).decode()
    return _parse(content), gist["updated_at"]


def _parse(content: str) -> dict[str, Any]:
    try:
        document = json.loads(content)
        if document["format"] != "apiforge-sync" or document["version"] != 1:
            raise _invalid()
        entities = {
            key: snapshot.normalize(key, data) for key, data in document["entities"].items()
        }
        if any(key.partition(":")[2] != entity["id"] for key, entity in entities.items()):
            raise _invalid()
        files = {item["id"]: item for item in document["files"]}
        return {"entities": entities, "deleted": set(document["deleted"]), "files": files}
    except (ValueError, KeyError, TypeError, AttributeError, ValidationError) as exc:
        raise _invalid() from exc


def _pack_files(
    session: Session, files_dir: Path, entities: Entities, remote: dict[str, Any]
) -> list[dict[str, Any]]:
    packed = []
    for file_id in sorted(snapshot.used_files(entities)):
        stored, path = session.get(StoredFile, file_id), files_dir / file_id
        if stored is not None and path.is_file():
            packed.append(
                {
                    "id": file_id,
                    "name": stored.name,
                    "content_type": stored.content_type,
                    "data": base64.b64encode(path.read_bytes()).decode(),
                }
            )
        elif file_id in remote:
            packed.append(remote[file_id])
    return packed


def _unpack_files(
    session: Session, files_dir: Path, entities: Entities, remote: dict[str, Any]
) -> None:
    for file_id in snapshot.used_files(entities):
        item = remote.get(file_id)
        if item is None or session.get(StoredFile, file_id) is not None:
            continue
        try:
            content = base64.b64decode(item["data"], validate=True)
            stored = StoredFile(
                id=file_id,
                name=str(item["name"])[:300],
                content_type=str(item["content_type"])[:200],
                size=len(content),
            )
        except (ValueError, KeyError, TypeError) as exc:
            raise _invalid() from exc
        # `used_files` only holds identifiers that the request model accepted.
        if not file_id.isalnum():
            raise _invalid()
        files_dir.mkdir(parents=True, exist_ok=True)
        (files_dir / file_id).write_bytes(content)
        session.add(stored)


def sync(github: GitHub, session: Session, files_dir: Path) -> Outcome:
    if not lock.acquire(blocking=False):
        raise AppError(409, "sync_running", "A sync is already running")
    try:
        for _ in range(ATTEMPTS):
            outcome = _attempt(github, session, files_dir)
            if outcome:
                return outcome
        raise AppError(409, "sync_busy", "Another computer is syncing at the same time")
    finally:
        lock.release()


def _attempt(github: GitHub, session: Session, files_dir: Path) -> Outcome | None:
    state = read_state(session)
    found = find_gist(github)
    remote: dict[str, Any] = {"entities": {}, "deleted": set(), "files": {}}
    seen = None
    if found:
        remote, seen = _download(github, found["id"])
    base = state.get("base", {})
    aliases = state.get("aliases", {})
    local = snapshot.read_local(session, aliases)
    matched = snapshot.match_projects(local, remote["entities"], aliases, base)
    if matched != aliases:
        aliases, local = matched, snapshot.read_local(session, matched)
    merged = merge(base, local, remote["entities"], remote["deleted"], new_id)
    document = {
        "format": "apiforge-sync",
        "version": 1,
        "entities": merged.entities,
        "deleted": sorted(merged.deleted),
        "files": _pack_files(session, files_dir, merged.entities, remote["files"]),
    }
    content = json.dumps(document, ensure_ascii=False, sort_keys=True)
    if len(content.encode()) > MAX_GIST:
        raise AppError(413, "github_backup_too_large", "The copy is larger than 10 MB")
    sent = {
        key
        for key in merged.entities.keys() | remote["entities"].keys()
        if merged.entities.get(key) != remote["entities"].get(key)
    }
    received = {
        key
        for key in merged.entities.keys() | local.keys()
        if merged.entities.get(key) != local.get(key)
    }
    changed = not found or sent or merged.deleted != remote["deleted"]
    url = found["html_url"] if found else ""
    if changed:
        files = {GIST_FILE: {"content": content}}
        if found:
            # Someone may have written since the copy was read.
            if github.api("GET", f"/gists/{found['id']}").json()["updated_at"] != seen:
                return None
            saved = github.api("PATCH", f"/gists/{found['id']}", json={"files": files})
        else:
            body = {"description": GIST_NAME, "public": False, "files": files}
            saved = github.api("POST", "/gists", json=body)
        url = saved.json()["html_url"]
    _unpack_files(session, files_dir, merged.entities, remote["files"])
    snapshot.write_local(session, merged.entities, local, aliases)
    synced_at = datetime.now(UTC).isoformat()
    write_state(
        session,
        {
            **state,
            "aliases": aliases,
            "base": {key: digest(entity) for key, entity in merged.entities.items()},
            "url": url,
            "synced_at": synced_at,
        },
    )
    return Outcome(len(received), len(sent), merged.conflicts, url, synced_at)
