from typing import Any

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from app.core.errors import AppError
from app.database.models import Project
from app.database.session import SessionDep
from app.engine.network import CheckStep, NetworkSettings, check_connection
from app.engine.oauth import BrowserLogin, grant_fields, request_token
from app.engine.scan import OpenPort, scan
from app.engine.spec import Auth
from app.modules.environments.service import load_variables
from app.modules.network.store import cookie_key, network_settings, read_setting, write_setting
from app.modules.workspace.schemas import InputModel
from app.modules.workspace.service import get_or_404

router = APIRouter(tags=["network"])


class CookieOut(BaseModel):
    name: str
    value: str
    domain: str
    path: str
    secure: bool
    expires: int | None


class CheckInput(InputModel):
    project_id: str
    environment_id: str | None = None
    url: str = Field(min_length=1, max_length=20_000)


class OfflineInput(InputModel):
    offline: bool


class ScanInput(InputModel):
    target: str = Field(min_length=1, max_length=300)
    ports: str = Field(min_length=1, max_length=1000)


class TokenInput(InputModel):
    project_id: str
    environment_id: str | None = None
    auth: Auth


class TokenOut(BaseModel):
    access_token: str
    refresh_token: str
    expires_in: int | None


class LoginOut(BaseModel):
    url: str
    redirect_uri: str


class LoginStatus(BaseModel):
    state: str
    error: str = ""
    token: TokenOut | None = None


@router.get("/network/settings")
def get_network_settings(session: SessionDep) -> NetworkSettings:
    return network_settings(session)


@router.put("/network/settings")
def save_network_settings(data: NetworkSettings, session: SessionDep) -> NetworkSettings:
    write_setting(session, "network", data.model_dump())
    session.commit()
    return data


@router.post("/network/check")
def check(data: CheckInput, session: SessionDep) -> list[CheckStep]:
    variables, _ = load_variables(session, data.project_id, data.environment_id)
    url = variables.resolve(data.url).strip()
    variables.raise_for_problems()
    settings = network_settings(session)
    session.rollback()
    return check_connection(settings, url)


@router.put("/network/offline", status_code=204)
def set_offline(data: OfflineInput, request: Request) -> None:
    request.app.state.sender.offline = data.offline


@router.post("/network/scan")
def scan_network(data: ScanInput) -> list[OpenPort]:
    return scan(data.target, data.ports)


@router.get("/projects/{project_id}/cookies", response_model=list[CookieOut])
def list_cookies(project_id: str, session: SessionDep) -> Any:
    get_or_404(session, Project, project_id)
    return read_setting(session, cookie_key(project_id)) or []


@router.delete("/projects/{project_id}/cookies", status_code=204)
def delete_cookies(
    project_id: str,
    session: SessionDep,
    name: str | None = None,
    domain: str | None = None,
    path: str | None = None,
) -> None:
    """Without a name every cookie of the project goes."""
    get_or_404(session, Project, project_id)
    kept = []
    if name is not None:
        kept = [
            item
            for item in read_setting(session, cookie_key(project_id)) or []
            if (item["name"], item["domain"], item["path"]) != (name, domain, path)
        ]
    write_setting(session, cookie_key(project_id), kept)
    session.commit()


def _filled_auth(data: TokenInput, session: SessionDep) -> Auth:
    variables, _ = load_variables(session, data.project_id, data.environment_id)
    auth = Auth.model_validate(
        {
            key: variables.resolve(value) if isinstance(value, str) else value
            for key, value in data.auth.model_dump().items()
        }
    )
    variables.raise_for_problems()
    return auth


@router.post("/oauth/token")
def fetch_token(data: TokenInput, session: SessionDep) -> TokenOut:
    auth = _filled_auth(data, session)
    network = network_settings(session)
    session.rollback()
    token = request_token(auth, grant_fields(auth), network)
    return TokenOut(**token.__dict__)


@router.post("/oauth/login")
def start_login(data: TokenInput, request: Request, session: SessionDep) -> LoginOut:
    auth = _filled_auth(data, session)
    if not auth.auth_url.startswith(("https://", "http://")):
        raise AppError(422, "oauth_failed", "Set the authorization URL", {"reason": "auth_url"})
    if previous := request.app.state.oauth_login:
        previous.cancel()
        previous.done.wait(1)
    login = BrowserLogin(auth, network_settings(session))
    request.app.state.oauth_login = login
    return LoginOut(url=login.url, redirect_uri=login.redirect_uri)


@router.get("/oauth/login")
def login_status(request: Request) -> LoginStatus:
    login = request.app.state.oauth_login
    if login is None:
        return LoginStatus(state="none")
    if not login.done.is_set():
        return LoginStatus(state="pending")
    if login.token is None:
        return LoginStatus(state="failed", error=login.error)
    return LoginStatus(state="done", token=TokenOut(**login.token.__dict__))


@router.delete("/oauth/login", status_code=204)
def cancel_login(request: Request) -> None:
    if login := request.app.state.oauth_login:
        login.cancel()
        request.app.state.oauth_login = None
