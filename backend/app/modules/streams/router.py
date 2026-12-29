import json
from typing import Annotated, Any

import grpc
from fastapi import APIRouter, Query, Request
from pydantic import BaseModel, Field

from app.core.errors import AppError
from app.database.models import Project
from app.database.session import SessionDep
from app.engine import grpc_client
from app.engine.cookies import load_jar
from app.engine.executor import prepare
from app.engine.network import is_local
from app.engine.spec import RequestSpec
from app.engine.sse import run_events
from app.engine.streams import Stream, open_socket, run_subscription, run_websocket
from app.engine.variables import Variables
from app.modules.environments.service import load_variables
from app.modules.network.store import cookie_key, network_settings, read_setting
from app.modules.workspace.schemas import InputModel
from app.modules.workspace.service import get_or_404, resolve_auth

router = APIRouter(tags=["streams"])


class StreamInput(InputModel):
    project_id: str
    environment_id: str | None = None
    collection_id: str | None = None
    spec: RequestSpec


class StreamOut(BaseModel):
    id: str
    # Whether messages can be written into it.
    can_send: bool


class StreamEvent(BaseModel):
    index: int
    kind: str
    text: str
    time: float
    event: str = ""
    id: str = ""


class StreamPage(BaseModel):
    events: list[StreamEvent]
    closed: bool


class MessageInput(InputModel):
    text: str = Field(default="", max_length=1_000_000)
    # Ends the sending side of a gRPC call.
    end: bool = False


class GrpcMethod(BaseModel):
    name: str
    client_streaming: bool
    server_streaming: bool
    example: str


def _context(data: StreamInput, request: Request, session: SessionDep) -> tuple[Any, ...]:
    get_or_404(session, Project, data.project_id)
    variables, _ = load_variables(session, data.project_id, data.environment_id)
    spec = resolve_auth(session, data.spec, data.project_id, data.collection_id)
    network = network_settings(session)
    jar = None
    if spec.options.use_cookies:
        jar = load_jar(read_setting(session, cookie_key(data.project_id)) or [])
    session.rollback()
    return spec, variables, network, jar


def _protos(spec: RequestSpec, request: Request) -> dict[str, bytes]:
    find = request.app.state.sender.find_file
    found = [find(item.file_id) for item in spec.grpc.protos]
    return {item.name: item.path.read_bytes() for item in found}


@router.post("/grpc/methods")
def grpc_methods(data: StreamInput, request: Request, session: SessionDep) -> list[GrpcMethod]:
    spec, variables, network, _ = _context(data, request, session)
    url = variables.resolve(spec.url).strip()
    variables.raise_for_problems()
    protos = _protos(spec, request)
    with grpc_client.open_channel(url, network) as channel:
        try:
            catalog = grpc_client.load_catalog(channel, protos, spec.options.timeout_ms / 1000)
            return [GrpcMethod(**item) for item in grpc_client.describe(catalog)]
        except (grpc.RpcError, KeyError) as exc:
            raise AppError(
                422, "no_reflection", "Services cannot be listed", {"reason": str(exc)[:500]}
            ) from exc


def _grpc_work(spec: RequestSpec, variables: Variables, network: Any, protos: dict[str, bytes]):
    url = variables.resolve(spec.url).strip()
    first = variables.resolve(spec.body.text)
    metadata = [
        (variables.resolve(i.key).lower(), variables.resolve(i.value))
        for i in spec.headers
        if i.enabled and i.key.strip()
    ]
    if spec.auth.type in ("bearer", "oauth2") and spec.auth.token.strip():
        metadata.append(("authorization", f"Bearer {variables.resolve(spec.auth.token)}"))
    variables.raise_for_problems()

    def work(stream: Stream) -> None:
        with grpc_client.open_channel(url, network) as channel:
            catalog = grpc_client.load_catalog(channel, protos, spec.options.timeout_ms / 1000)
            method = catalog.method(spec.grpc.method)
            call = grpc_client.callable_of(channel, method)

            def outgoing():
                for text in stream.messages():
                    message = grpc_client.encode(method, text)
                    stream.add("sent", text)
                    yield message

            try:
                if method.client_streaming:
                    response = (
                        call.future(outgoing(), metadata=metadata)
                        if not (method.server_streaming)
                        else call(outgoing(), metadata=metadata)
                    )
                else:
                    message = grpc_client.encode(method, first)
                    stream.add("sent", first)
                    response = (
                        call(message, metadata=metadata)
                        if method.server_streaming
                        else call.future(message, metadata=metadata)
                    )
                stream.on_close = response.cancel
                stream.add("open")
                if method.server_streaming:
                    for item in response:
                        stream.add("received", grpc_client.decode(item))
                else:
                    stream.add("received", grpc_client.decode(response.result()))
            except grpc.RpcError as exc:
                if not stream.closing.is_set():
                    stream.add("error", f"{exc.code().name}: {exc.details()}")

    return work


@router.post("/streams", status_code=201)
def open_stream(data: StreamInput, request: Request, session: SessionDep) -> StreamOut:
    spec, variables, network, jar = _context(data, request, session)
    stream = Stream(variables.mask)
    can_send = spec.protocol == "websocket"
    if spec.protocol == "grpc":
        work = _grpc_work(spec, variables, network, _protos(spec, request))
        can_send = True
    else:
        find = request.app.state.sender.find_file
        events = spec.protocol == "http" and any(
            item.enabled
            and item.key.strip().lower() == "accept"
            and "text/event-stream" in item.value.lower()
            for item in spec.headers
        )
        subscription = not events and spec.protocol == "http" and spec.body.mode == "graphql"
        # Headers and authorization are built the same way as for a request.
        prepared = prepare(
            spec if subscription or events else spec.model_copy(update={"body": type(spec.body)()}),
            variables,
            find,
        )
        url, headers, timeout = prepared.url, prepared.headers, spec.options.timeout_ms / 1000
        verify = spec.options.verify_tls
        if events:

            def work(target: Stream) -> None:
                follow = spec.options.follow_redirects
                run_events(target, prepared, network, verify, follow, jar, timeout)

        elif subscription:
            payload = json.loads(prepared.content or b"{}")
            auth = next((v for k, v in headers if k.lower() == "authorization"), "")

            def work(target: Stream) -> None:
                socket = open_socket(
                    url, headers, network, verify, jar, timeout, "graphql-transport-ws"
                )
                run_subscription(target, socket, payload, auth)

        elif spec.protocol == "websocket":

            def work(target: Stream) -> None:
                run_websocket(target, open_socket(url, headers, network, verify, jar, timeout))

        else:
            raise AppError(422, "not_a_stream", "This request has one response")
    target = variables.resolve(data.spec.url).strip()
    if request.app.state.sender.offline and not is_local(
        target if "://" in target else f"//{target}"
    ):
        raise AppError(422, "offline", "Offline mode: only local addresses")
    request.app.state.streams.start(stream, work)
    return StreamOut(id=stream.id, can_send=can_send)


@router.get("/streams/{stream_id}")
def read_stream(
    stream_id: str,
    request: Request,
    after: Annotated[int, Query(ge=0)] = 0,
    wait: Annotated[float, Query(ge=0, le=25)] = 0,
) -> StreamPage:
    stream = request.app.state.streams.get(stream_id)
    events = stream.read(after, wait)
    closed = stream.closed and (not events or events[-1]["kind"] == "closed")
    return StreamPage(events=events, closed=closed)


@router.post("/streams/{stream_id}/messages", status_code=202)
def send_message(stream_id: str, data: MessageInput, request: Request) -> None:
    request.app.state.streams.get(stream_id).send(None if data.end else data.text)


@router.delete("/streams/{stream_id}", status_code=204)
def close_stream(stream_id: str, request: Request) -> None:
    request.app.state.streams.remove(stream_id)
