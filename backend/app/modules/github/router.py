from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel

from app.core.errors import AppError
from app.database.models import Project
from app.database.session import SessionDep
from app.modules.github import service
from app.modules.github.client import GitHub
from app.modules.sync import service as sync_service
from app.modules.workspace.schemas import ProjectOut

router = APIRouter(prefix="/github", tags=["github"])


def anonymous(request: Request) -> GitHub:
    return GitHub(transport=request.app.state.github_transport)


def signed_in(request: Request) -> GitHub:
    token = request.app.state.github_tokens.get()
    if not token:
        raise AppError(409, "github_not_connected", "Sign in to GitHub first")
    return GitHub(token, request.app.state.github_transport)


Anonymous = Annotated[GitHub, Depends(anonymous)]
SignedIn = Annotated[GitHub, Depends(signed_in)]


class AccountOut(BaseModel):
    connected: bool
    login: str | None = None
    name: str | None = None
    avatar: str | None = None


class CodeOut(BaseModel):
    user_code: str
    verification_uri: str
    interval: int


class PollOut(BaseModel):
    state: Literal["pending", "connected", "expired", "denied"]
    interval: int = 0


class GistOut(BaseModel):
    exists: bool
    url: str | None = None
    updated_at: str | None = None


class RepositoryOut(BaseModel):
    full_name: str
    private: bool


class RepositoriesOut(BaseModel):
    items: list[RepositoryOut]
    next_page: int | None


class FilesOut(BaseModel):
    items: list[str]
    truncated: bool


class FileOut(BaseModel):
    content: str


@router.get("/account")
def account(request: Request) -> AccountOut:
    if not request.app.state.github_tokens.get():
        return AccountOut(connected=False)
    github = signed_in(request)
    try:
        user = github.api("GET", "/user").json()
    except AppError as error:
        if error.code != "github_not_connected":
            raise
        # The token was revoked on github.com.
        request.app.state.github_tokens.delete()
        return AccountOut(connected=False)
    picture = service.avatar(github, user.get("avatar_url", ""))
    return AccountOut(connected=True, login=user["login"], name=user.get("name"), avatar=picture)


@router.post("/login")
def start(request: Request, github: Anonymous) -> CodeOut:
    client_id = request.app.state.settings.github_client_id
    login, data = service.start_login(github, client_id)
    request.app.state.github_login = login
    return CodeOut(
        user_code=data["user_code"],
        verification_uri=data["verification_uri"],
        interval=login.interval,
    )


@router.post("/login/poll")
def poll(request: Request, github: Anonymous) -> PollOut:
    login = request.app.state.github_login
    if login is None:
        return PollOut(state="expired")
    client_id = request.app.state.settings.github_client_id
    state, token = service.poll_login(github, client_id, login)
    if token:
        request.app.state.github_tokens.set(token)
    if state != "pending":
        request.app.state.github_login = None
    return PollOut(state=state, interval=login.interval)


@router.delete("/login", status_code=204)
def sign_out(request: Request) -> None:
    request.app.state.github_login = None
    request.app.state.github_tokens.delete()


def _gist(gist: dict | None) -> GistOut:
    if not gist:
        return GistOut(exists=False)
    return GistOut(exists=True, url=gist["html_url"], updated_at=gist["updated_at"])


@router.get("/gist")
def gist_state(github: SignedIn) -> GistOut:
    return _gist(service.find_gist(github))


@router.post("/gist")
def save_gist(request: Request, github: SignedIn, session: SessionDep) -> GistOut:
    content = service.build_backup(session, request.app.state.settings.files_dir)
    # The database stays free while the backup is uploading.
    session.rollback()
    return _gist(service.upload_backup(github, content))


@router.post("/gist/restore", response_model=list[ProjectOut], status_code=201)
def restore_gist(request: Request, github: SignedIn, session: SessionDep) -> list[Project]:
    return service.restore_from_gist(github, session, request.app.state.settings.files_dir)


class SyncState(BaseModel):
    auto: bool = False
    url: str | None = None
    synced_at: str | None = None


class SyncSettings(BaseModel):
    auto: bool


class SyncOut(BaseModel):
    received: int
    sent: int
    conflicts: int
    url: str
    synced_at: str


@router.get("/sync")
def sync_state(session: SessionDep) -> SyncState:
    return SyncState.model_validate(sync_service.read_state(session))


@router.put("/sync")
def set_sync(data: SyncSettings, session: SessionDep) -> SyncState:
    state = sync_service.read_state(session) | {"auto": data.auto}
    sync_service.write_state(session, state)
    return SyncState.model_validate(state)


@router.post("/sync")
def run_sync(request: Request, github: SignedIn, session: SessionDep) -> SyncOut:
    outcome = sync_service.sync(github, session, request.app.state.settings.files_dir)
    return SyncOut.model_validate(outcome, from_attributes=True)


@router.get("/repositories")
def list_repositories(github: SignedIn, page: Annotated[int, Query(ge=1)] = 1) -> RepositoriesOut:
    items, next_page = service.repositories(github, page)
    return RepositoriesOut(
        items=[RepositoryOut(full_name=i["full_name"], private=i["private"]) for i in items],
        next_page=next_page,
    )


@router.get("/repositories/{owner}/{name}/files")
def list_files(owner: str, name: str, github: SignedIn) -> FilesOut:
    items, truncated = service.documents(github, owner, name)
    return FilesOut(items=items, truncated=truncated)


@router.get("/repositories/{owner}/{name}/file")
def read_file(
    owner: str,
    name: str,
    github: SignedIn,
    path: Annotated[str, Query(max_length=1000)],
) -> FileOut:
    return FileOut(content=service.document(github, owner, name, path))
