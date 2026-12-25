import base64
import io
import re
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote, urlsplit

from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.database.models import Project
from app.modules.backup.service import restore_backup, write_backup
from app.modules.github.client import GitHub
from app.modules.importing.service import MAX_DOCUMENT

SCOPES = "gist repo"
GRANT = "urn:ietf:params:oauth:grant-type:device_code"
GIST_FILE = "apiforge-backup.b64"
GIST_NAME = "APIForge backup"
# GitHub serves a file of a gist through the API up to 10 MB.
MAX_GIST = 10 * 1024 * 1024
MAX_AVATAR = 500 * 1024
GIST_PAGES = 5


@dataclass
class Login:
    """A sign-in that waits until the user enters the code on github.com."""

    device_code: str
    interval: int
    expires_at: float


def start_login(github: GitHub, client_id: str) -> tuple[Login, dict[str, Any]]:
    data = github.form("/login/device/code", {"client_id": client_id, "scope": SCOPES})
    if "device_code" not in data:
        raise AppError(502, "github_login_failed", str(data.get("error", "no code")))
    login = Login(data["device_code"], data["interval"], time.monotonic() + data["expires_in"])
    return login, data


def poll_login(github: GitHub, client_id: str, login: Login) -> tuple[str, str | None]:
    """Returns the state of the sign-in and, when it is done, the token."""
    if time.monotonic() > login.expires_at:
        return "expired", None
    data = github.form(
        "/login/oauth/access_token",
        {"client_id": client_id, "device_code": login.device_code, "grant_type": GRANT},
    )
    if token := data.get("access_token"):
        return "connected", token
    match data.get("error"):
        case "authorization_pending":
            return "pending", None
        case "slow_down":
            login.interval = data.get("interval", login.interval + 5)
            return "pending", None
        case "expired_token":
            return "expired", None
        case "access_denied":
            return "denied", None
        case error:
            raise AppError(502, "github_login_failed", str(error))


def avatar(github: GitHub, url: str) -> str | None:
    """A data link: the page may not load pictures from other sites."""
    if urlsplit(url).hostname != "avatars.githubusercontent.com":
        return None
    try:
        content = github.public(f"{url}{'&' if '?' in url else '?'}s=64")
    except AppError:
        return None
    if len(content) > MAX_AVATAR:
        return None
    kind = "png" if content.startswith(b"\x89PNG") else "jpeg"
    return f"data:image/{kind};base64,{base64.b64encode(content).decode()}"


def find_gist(github: GitHub) -> dict[str, Any] | None:
    for page in range(1, GIST_PAGES + 1):
        items = github.api("GET", "/gists", params={"per_page": 100, "page": page}).json()
        for gist in items:
            if gist.get("description") == GIST_NAME and GIST_FILE in gist.get("files", {}):
                return gist
        if len(items) < 100:
            break
    return None


def build_backup(session: Session, files_dir: Any) -> str:
    archive = io.BytesIO()
    # Anyone with the link can read a gist, so no secret values go into it.
    write_backup(session, files_dir, archive, None, secrets=False, redact=True)
    content = base64.b64encode(archive.getvalue()).decode()
    if len(content) > MAX_GIST:
        raise AppError(413, "github_backup_too_large", "The backup is larger than 10 MB")
    return content


def upload_backup(github: GitHub, content: str) -> dict[str, Any]:
    files = {GIST_FILE: {"content": content}}
    if gist := find_gist(github):
        return github.api("PATCH", f"/gists/{gist['id']}", json={"files": files}).json()
    body = {"description": GIST_NAME, "public": False, "files": files}
    return github.api("POST", "/gists", json=body).json()


def restore_from_gist(github: GitHub, session: Session, files_dir: Any) -> list[Project]:
    found = find_gist(github)
    if not found:
        raise AppError(404, "github_no_backup", "No backup in the gists")
    file = github.api("GET", f"/gists/{found['id']}").json()["files"][GIST_FILE]
    content = file.get("content") or ""
    if file.get("truncated"):
        url = file.get("raw_url", "")
        if urlsplit(url).hostname != "gist.githubusercontent.com" or file.get("size", 0) > MAX_GIST:
            raise AppError(413, "github_backup_too_large", "The backup is larger than 10 MB")
        content = github.public(url).decode()
    try:
        archive = base64.b64decode(content, validate=True)
    except ValueError as exc:
        raise AppError(422, "invalid_backup", "Not an APIForge backup") from exc
    return restore_backup(session, files_dir, io.BytesIO(archive))


_NAME = re.compile(r"^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$")
_DOCUMENT = re.compile(r"\.(json|ya?ml)$", re.IGNORECASE)
_LIKELY = re.compile(r"openapi|swagger|postman", re.IGNORECASE)
MAX_FILES_LISTED = 200


def _repository(owner: str, name: str) -> str:
    if not _NAME.match(owner) or not _NAME.match(name):
        raise AppError(422, "github_not_found", "Not a repository name")
    return f"/repos/{owner}/{name}"


def repositories(github: GitHub, page: int) -> tuple[list[dict[str, Any]], int | None]:
    params = {"per_page": 100, "page": page, "sort": "pushed"}
    items = github.api("GET", "/user/repos", params=params).json()
    return items, page + 1 if len(items) == 100 else None


def documents(github: GitHub, owner: str, name: str) -> tuple[list[str], bool]:
    """Files that may describe an API, the likely ones first."""
    tree = github.api(
        "GET", f"{_repository(owner, name)}/git/trees/HEAD", params={"recursive": "1"}
    ).json()
    paths = [
        item["path"]
        for item in tree["tree"]
        if item["type"] == "blob"
        and _DOCUMENT.search(item["path"])
        and "node_modules/" not in item["path"]
    ]
    paths.sort(key=lambda path: (not _LIKELY.search(path), path.count("/"), path))
    cut = len(paths) > MAX_FILES_LISTED
    return paths[:MAX_FILES_LISTED], cut or bool(tree.get("truncated"))


def document(github: GitHub, owner: str, name: str, path: str) -> str:
    if any(part in ("", ".", "..") for part in path.split("/")):
        raise AppError(422, "github_not_found", "Not a file path")
    response = github.api(
        "GET",
        f"{_repository(owner, name)}/contents/{quote(path)}",
        headers={"Accept": "application/vnd.github.raw+json"},
    )
    if len(response.content) > MAX_DOCUMENT:
        raise AppError(413, "import_download_failed", "The file is larger than 20 MB")
    try:
        return response.content.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise AppError(422, "unsupported_import", "Not a text file") from exc
