"""gRPC calls without generated code: descriptions come from reflection or .proto files."""

import json
import tempfile
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from importlib.resources import files
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import grpc
from google.protobuf import descriptor_pb2, descriptor_pool, json_format, message_factory
from google.protobuf.descriptor import Descriptor, FieldDescriptor, MethodDescriptor
from grpc_reflection.v1alpha.proto_reflection_descriptor_database import (
    ProtoReflectionDescriptorDatabase,
)
from grpc_tools import protoc

from app.core.errors import AppError
from app.engine.network import NetworkSettings, _matches, proxy_for

MAX_MESSAGE = 20 * 1024 * 1024


def _failed(code: str, message: str, reason: str) -> AppError:
    return AppError(422, code, message, {"reason": reason[:500]})


def target_of(url: str) -> tuple[str, bool]:
    """host:port and whether TLS is on, from "grpc://host:port" or "host:port"."""
    parts = urlsplit(url if "://" in url else f"grpc://{url}")
    secure = parts.scheme in ("grpcs", "https")
    try:
        host, port = parts.hostname, parts.port or (443 if secure else 50051)
    except ValueError:
        host, port = None, 0
    if not host:
        raise _failed("invalid_url", "Use host:port or grpcs://host:port", url)
    return f"[{host}]:{port}" if ":" in host else f"{host}:{port}", secure


@contextmanager
def open_channel(url: str, network: NetworkSettings) -> Iterator[grpc.Channel]:
    target, secure = target_of(url)
    options = [("grpc.max_receive_message_length", MAX_MESSAGE)]
    if proxy_for(network, f"{'https' if secure else 'http'}://{target}") is None:
        options.append(("grpc.enable_http_proxy", 0))
    if not secure:
        channel = grpc.insecure_channel(target, options)
    else:
        parts = urlsplit(f"//{target}")
        try:
            root = Path(network.ca_file).read_bytes() if network.ca_file else None
            key = chain = None
            for item in network.client_certificates:
                if _matches(item.host, parts.hostname or "", parts.port):
                    chain = Path(item.cert_file).read_bytes()
                    key = Path(item.key_file or item.cert_file).read_bytes()
                    break
        except OSError as exc:
            raise _failed(
                "certificate_unreadable", "A certificate file cannot be used", str(exc)
            ) from exc
        credentials = grpc.ssl_channel_credentials(root, key, chain)
        channel = grpc.secure_channel(target, credentials, options)
    with channel:
        yield channel


def compile_protos(sources: dict[str, bytes]) -> tuple[descriptor_pool.DescriptorPool, list[str]]:
    """Compiles uploaded .proto files; returns their pool and service names."""
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        names = []
        for name, content in sources.items():
            name = Path(name).name
            (root / name).write_bytes(content)
            names.append(name)
        output = root / "set.bin"
        included = str(files("grpc_tools") / "_proto")
        code = protoc.main(
            [
                "protoc",
                f"--proto_path={root}",
                f"--proto_path={included}",
                "--include_imports",
                f"--descriptor_set_out={output}",
                *names,
            ]
        )
        if code or not output.is_file():
            raise _failed("invalid_proto", "The .proto files do not compile", ", ".join(names))
        described = descriptor_pb2.FileDescriptorSet.FromString(output.read_bytes())
    pool = descriptor_pool.DescriptorPool()
    services = []
    for item in described.file:
        pool.Add(item)
        prefix = f"{item.package}." if item.package else ""
        if item.name in names:
            services.extend(prefix + service.name for service in item.service)
    return pool, services


@dataclass
class Catalog:
    pool: descriptor_pool.DescriptorPool
    services: list[str]

    def method(self, full_name: str) -> MethodDescriptor:
        service, _, method = full_name.strip().lstrip("/").partition("/")
        try:
            return self.pool.FindServiceByName(service).methods_by_name[method]
        except KeyError as exc:
            raise _failed("unknown_method", "There is no such method", full_name) from exc


def load_catalog(channel: grpc.Channel, protos: dict[str, bytes], timeout: float) -> Catalog:
    if protos:
        return Catalog(*compile_protos(protos))
    try:
        grpc.channel_ready_future(channel).result(timeout=timeout)
        database = ProtoReflectionDescriptorDatabase(channel)
        services = [n for n in database.get_services() if not n.startswith("grpc.reflection.")]
        return Catalog(descriptor_pool.DescriptorPool(database), services)
    except grpc.FutureTimeoutError as exc:
        raise _failed("connect_failed", "The server is not reachable", "timeout") from exc
    except grpc.RpcError as exc:
        raise _failed(
            "no_reflection", "The server has no reflection; add .proto files", str(exc.details())
        ) from exc


def _example(message: Descriptor, seen: tuple[str, ...] = ()) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for item in message.fields:
        kind = item.type
        if kind == FieldDescriptor.TYPE_MESSAGE:
            name = item.message_type.full_name
            value = {} if name in seen else _example(item.message_type, (*seen, name))
        elif kind == FieldDescriptor.TYPE_ENUM:
            value = item.enum_type.values[0].name
        elif kind == FieldDescriptor.TYPE_BOOL:
            value = False
        elif kind in (FieldDescriptor.TYPE_STRING, FieldDescriptor.TYPE_BYTES):
            value = ""
        else:
            value = 0
        result[item.json_name] = [value] if item.is_repeated else value
    return result


def describe(catalog: Catalog) -> list[dict[str, Any]]:
    methods = []
    for service in catalog.services:
        for method in catalog.pool.FindServiceByName(service).methods:
            methods.append(
                {
                    "name": f"{service}/{method.name}",
                    "client_streaming": method.client_streaming,
                    "server_streaming": method.server_streaming,
                    "example": json.dumps(_example(method.input_type), indent=2),
                }
            )
    return methods


def encode(method: MethodDescriptor, text: str) -> Any:
    message = message_factory.GetMessageClass(method.input_type)()
    try:
        return json_format.Parse(text.strip() or "{}", message)
    except json_format.ParseError as exc:
        raise _failed("invalid_message", "The message does not fit the method", str(exc)) from exc


def decode(message: Any) -> str:
    return json_format.MessageToJson(message, indent=2, ensure_ascii=False)


def callable_of(channel: grpc.Channel, method: MethodDescriptor) -> Any:
    kind = (
        f"{'stream' if method.client_streaming else 'unary'}_"
        f"{'stream' if method.server_streaming else 'unary'}"
    )
    response = message_factory.GetMessageClass(method.output_type)
    return getattr(channel, kind)(
        f"/{method.containing_service.full_name}/{method.name}",
        request_serializer=lambda item: item.SerializeToString(),
        response_deserializer=response.FromString,
    )
