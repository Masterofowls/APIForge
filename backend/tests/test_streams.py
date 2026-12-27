import json
import threading
from concurrent import futures

import grpc
import pytest
from google.protobuf import descriptor_pool, message_factory
from grpc_reflection.v1alpha import reflection
from websockets.sync.server import serve

from app.engine.grpc_client import compile_protos

PROTO = b"""
syntax = "proto3";
package demo;
message Ping { string name = 1; int32 times = 2; }
message Pong { string text = 1; }
service Echo {
  rpc Say(Ping) returns (Pong);
  rpc Repeat(Ping) returns (stream Pong);
  rpc Collect(stream Ping) returns (Pong);
  rpc Talk(stream Ping) returns (stream Pong);
}
"""


@pytest.fixture(scope="module")
def grpc_server():
    pool, _ = compile_protos({"demo.proto": PROTO})
    ping = message_factory.GetMessageClass(pool.FindMessageTypeByName("demo.Ping"))
    pong = message_factory.GetMessageClass(pool.FindMessageTypeByName("demo.Pong"))

    def say(request, context):
        if request.name == "fail":
            context.abort(grpc.StatusCode.NOT_FOUND, "no such name")
        context.set_trailing_metadata(
            [("x-seen", dict(context.invocation_metadata()).get("x-a", ""))]
        )
        return pong(text=f"Hi {request.name}")

    def repeat(request, context):
        for index in range(request.times):
            yield pong(text=f"{request.name} {index}")

    def collect(requests, context):
        return pong(text="+".join(item.name for item in requests))

    def talk(requests, context):
        for item in requests:
            yield pong(text=item.name.upper())

    kinds = {
        "Say": (grpc.unary_unary_rpc_method_handler, say),
        "Repeat": (grpc.unary_stream_rpc_method_handler, repeat),
        "Collect": (grpc.stream_unary_rpc_method_handler, collect),
        "Talk": (grpc.stream_stream_rpc_method_handler, talk),
    }
    handlers = {
        name: make(
            work, request_deserializer=ping.FromString, response_serializer=pong.SerializeToString
        )
        for name, (make, work) in kinds.items()
    }
    server = grpc.server(futures.ThreadPoolExecutor(8))
    server.add_generic_rpc_handlers([grpc.method_handlers_generic_handler("demo.Echo", handlers)])
    # Reflection reads descriptions from the default pool.
    default = descriptor_pool.Default()
    try:
        default.FindServiceByName("demo.Echo")
    except KeyError:
        default.Add(_file_proto(pool))
    reflection.enable_server_reflection(("demo.Echo", reflection.SERVICE_NAME), server)
    port = server.add_insecure_port("127.0.0.1:0")
    server.start()
    yield f"127.0.0.1:{port}"
    server.stop(0)


def _file_proto(pool):
    from google.protobuf import descriptor_pb2

    proto = descriptor_pb2.FileDescriptorProto()
    pool.FindFileByName("demo.proto").CopyToProto(proto)
    return proto


@pytest.fixture(scope="module")
def socket_server():
    def handle(socket):
        if socket.subprotocol == "graphql-transport-ws":
            json.loads(socket.recv())
            socket.send('{"type": "connection_ack"}')
            query = json.loads(socket.recv())["payload"]["query"]
            socket.send(json.dumps({"type": "next", "id": "1", "payload": {"data": query}}))
            socket.send('{"type": "complete", "id": "1"}')
            return
        socket.send(socket.request.headers.get("X-A", "-"))
        for message in socket:
            socket.send(f"echo {message}")

    server = serve(
        handle,
        "127.0.0.1",
        0,
        subprotocols=None,
        select_subprotocol=lambda s, o: next(iter(o), None),
    )
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"ws://127.0.0.1:{server.socket.getsockname()[1]}"
    server.shutdown()


def open_stream(client, project, **spec):
    response = client.post("/api/streams", json={"project_id": project, "spec": spec})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def read_until(client, stream, done):
    events, after = [], 0
    for _ in range(100):
        page = client.get(f"/api/streams/{stream}?after={after}&wait=0.2").json()
        events += page["events"]
        after = events[-1]["index"] if events else 0
        if done(events, page["closed"]):
            return events
    raise AssertionError(events)


def received(events):
    return [item["text"] for item in events if item["kind"] == "received"]


def send(client, stream, **message):
    assert client.post(f"/api/streams/{stream}/messages", json=message).status_code == 202


def test_websocket_talks_both_ways(client, project, socket_server):
    headers = [{"key": "X-A", "value": "1"}]
    stream = open_stream(client, project, protocol="websocket", url=socket_server, headers=headers)
    read_until(client, stream, lambda events, _: received(events) == ["1"])
    send(client, stream, text="hi")
    read_until(client, stream, lambda events, _: "echo hi" in received(events))
    assert client.delete(f"/api/streams/{stream}").status_code == 204
    assert client.get(f"/api/streams/{stream}").status_code == 404


def test_graphql_subscription(client, project, socket_server):
    body = {"mode": "graphql", "text": "subscription { tick }"}
    stream = open_stream(client, project, url=socket_server, method="POST", body=body)
    events = read_until(client, stream, lambda _, closed: closed)
    assert "subscription { tick }" in received(events)[0]
    refused = client.post("/api/streams", json={"project_id": project, "spec": {"url": "x"}})
    assert refused.json()["error"]["code"] == "not_a_stream"


def test_grpc_unary_by_reflection(client, project, grpc_server):
    spec = {
        "protocol": "grpc",
        "url": grpc_server,
        "grpc": {"method": "demo.Echo/Say"},
        "headers": [{"key": "X-A", "value": "meta"}],
        "body": {"mode": "json", "text": '{"name": "Ann"}'},
        "assertions": [{"type": "json_path", "target": "$.text", "expected": "Hi Ann"}],
    }
    data = {"project_id": project, "spec": spec}
    methods = client.post("/api/grpc/methods", json=data).json()
    assert [m["name"].split("/")[1] for m in methods] == ["Say", "Repeat", "Collect", "Talk"]
    assert json.loads(methods[0]["example"]) == {"name": "", "times": 0}
    result = client.post("/api/execute", json=data).json()
    assert (result["status_code"], result["reason"]) == (0, "OK")
    assert result["assertions"][0]["passed"]
    assert ["x-seen", "meta"] in result["headers"]
    spec["body"]["text"] = '{"name": "fail"}'
    failed = client.post("/api/execute", json=data).json()
    assert failed["reason"].startswith("NOT_FOUND")
    spec["body"]["text"] = '{"wrong": 1}'
    assert client.post("/api/execute", json=data).json()["error"]["code"] == "invalid_message"


def test_grpc_server_stream_and_uploaded_proto(client, project, grpc_server):
    uploaded = client.post("/api/files", files={"file": ("demo.proto", PROTO)}).json()
    spec = {
        "protocol": "grpc",
        "url": f"grpc://{grpc_server}",
        "grpc": {"method": "demo.Echo/Repeat", "protos": [{"file_id": uploaded["id"]}]},
        "body": {"mode": "json", "text": '{"name": "a", "times": 2}'},
    }
    result = client.post("/api/execute", json={"project_id": project, "spec": spec}).json()
    assert [item["text"] for item in json.loads(result["body"])] == ["a 0", "a 1"]


@pytest.mark.parametrize(("method", "expected"), [("Collect", ["a+b"]), ("Talk", ["A", "B"])])
def test_grpc_client_streams(client, project, grpc_server, method, expected):
    stream = open_stream(
        client, project, protocol="grpc", url=grpc_server, grpc={"method": f"demo.Echo/{method}"}
    )
    for name in "ab":
        send(client, stream, text=json.dumps({"name": name}))
    send(client, stream, end=True)
    events = read_until(client, stream, lambda _, closed: closed)
    assert [json.loads(text)["text"] for text in received(events)] == expected
