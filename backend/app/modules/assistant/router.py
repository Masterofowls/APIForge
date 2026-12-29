from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from app.core.errors import AppError
from app.database.session import SessionDep
from app.modules.assistant import keys, providers, service
from app.modules.assistant.knowledge import instructions
from app.modules.github.client import GitHub
from app.modules.workspace.schemas import InputModel

router = APIRouter(prefix="/assistant", tags=["assistant"])


class Message(InputModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=20_000)


class ChatInput(InputModel):
    messages: list[Message] = Field(min_length=1, max_length=40)


class KeyInput(InputModel):
    provider: providers.Provider
    model: str = Field(default="", max_length=100)
    # Empty keeps the saved key of the same provider.
    key: str = Field(default="", max_length=500, repr=False)
    protect: bool = True
    password: str = Field(default="", max_length=200, repr=False)


class UnlockInput(InputModel):
    password: str = Field(min_length=1, max_length=200, repr=False)


class ConnectionOut(BaseModel):
    provider: providers.Provider
    model: str
    protected: bool
    # The password was not entered since the program started.
    locked: bool


class StatusOut(BaseModel):
    connected: bool
    # The own key of the user. Without it the free messages are used, if the build has them.
    own: ConnectionOut | None = None
    free: bool = False
    used: int = 0
    limit: int = service.MESSAGE_LIMIT


class ReplyOut(BaseModel):
    reply: str


class ModelsOut(BaseModel):
    items: list[str]


def _account(request: Request) -> str | None:
    """The number of the signed-in GitHub account: it stays when the login name changes."""
    state = request.app.state
    token = state.github_tokens.get()
    if not token:
        return None
    if state.assistant_account is None or state.assistant_account[0] != token:
        user = GitHub(token, state.github_transport).api("GET", "/user").json()
        state.assistant_account = (token, str(user["id"]))
    return state.assistant_account[1]


def _signed_in(request: Request) -> str:
    account = _account(request)
    if account is None:
        raise AppError(409, "github_not_connected", "Sign in to GitHub first")
    return account


def _online(request: Request) -> None:
    if request.app.state.sender.offline:
        raise AppError(409, "offline", "Offline mode: the assistant needs the internet")


def _key(request: Request, record: keys.Record) -> str:
    key = record.get("key") or request.app.state.assistant_unlocked
    if not key:
        raise AppError(409, "assistant_locked", "Enter the password of the key")
    return key


def _saved(request: Request) -> keys.Record:
    saved = request.app.state.assistant_connection.get()
    if not saved:
        raise AppError(409, "assistant_off", "No key for the assistant")
    return saved


def _connection(request: Request, record: keys.Record) -> ConnectionOut:
    protected = "data" in record
    return ConnectionOut(
        provider=record["provider"],
        model=record["model"],
        protected=protected,
        locked=protected and request.app.state.assistant_unlocked is None,
    )


@router.get("/status")
def status(request: Request, session: SessionDep) -> StatusOut:
    account = _account(request)
    saved = request.app.state.assistant_connection.get()
    return StatusOut(
        connected=account is not None,
        own=_connection(request, saved) if saved else None,
        free=bool(request.app.state.settings.groq_api_key),
        used=service.used(session, account) if account else 0,
    )


@router.put("/key", status_code=204)
def save_key(data: KeyInput, request: Request) -> None:
    _online(request)
    _signed_in(request)
    state = request.app.state
    store = state.assistant_connection
    saved = store.get()
    same = saved is not None and saved["provider"] == data.provider
    key = data.key.strip()
    model = data.model.strip() or providers.DEFAULT_MODELS[data.provider]
    # Another model for the saved key: the encrypted parts stay as they are.
    if same and not key and not data.password and data.protect == ("data" in saved):
        providers.models(data.provider, _key(request, saved), state.assistant_transport)
        store.set(saved | {"model": model})
        return
    if not key:
        if not same:
            raise AppError(422, "validation_failed", "Enter the key")
        key = _key(request, saved)
    if data.protect and len(data.password) < keys.MIN_PASSWORD:
        raise AppError(422, "assistant_short_password", "The password is too short")
    # Fails for a wrong key, before it is stored.
    providers.models(data.provider, key, state.assistant_transport)
    if data.protect:
        store.set(keys.seal(data.provider, model, key, data.password))
    else:
        store.set({"provider": data.provider, "model": model, "key": key})
    state.assistant_unlocked = key if data.protect else None


@router.post("/unlock", status_code=204)
def unlock(data: UnlockInput, request: Request) -> None:
    request.app.state.assistant_unlocked = keys.unseal(_saved(request), data.password)


@router.delete("/key", status_code=204)
def delete_key(request: Request) -> None:
    request.app.state.assistant_connection.delete()
    request.app.state.assistant_unlocked = None


@router.get("/models")
def list_models(request: Request) -> ModelsOut:
    _online(request)
    saved = _saved(request)
    items = providers.models(saved["provider"], saved["key"], request.app.state.assistant_transport)
    return ModelsOut(items=items)


@router.post("/messages")
def send(data: ChatInput, request: Request, session: SessionDep) -> ReplyOut:
    _online(request)
    if data.messages[-1].role != "user":
        raise AppError(422, "validation_failed", "The last message is not a question")
    saved = request.app.state.assistant_connection.get()
    free_key = request.app.state.settings.groq_api_key
    if not saved and not free_key:
        raise AppError(409, "assistant_off", "No key for the assistant")
    account = _signed_in(request)
    messages = [item.model_dump() for item in data.messages][-service.HISTORY :]
    own_key = _key(request, saved) if saved else None
    # An own key is not limited: the user pays for it.
    if not saved:
        service.reserve(session, account)
    provider = saved["provider"] if saved else "groq"
    try:
        reply = providers.chat(
            provider,
            own_key or free_key,
            saved["model"] if saved else providers.DEFAULT_MODELS["groq"],
            instructions(provider),
            messages,
            request.app.state.assistant_transport,
        )
    except AppError:
        if not saved:
            service.give_back(session, account)
        raise
    return ReplyOut(reply=reply)
