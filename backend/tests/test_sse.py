import httpx

from app.engine.executor import PreparedRequest
from app.engine.network import NetworkSettings
from app.engine.sse import parse, run_events
from app.engine.streams import Stream


def test_parses_events():
    text = [
        ": ping\r",
        '\nevent: order\r\nid: 7\r\ndata: {"a":1}\r\ndata: second\r\n\r\n',
        "data:next\n\n",
        "data: unfinished\n",
    ]
    first, second = parse(iter(text))
    assert (first.event, first.id, first.data) == ("order", "7", '{"a":1}\nsecond')
    assert (second.event, second.id, second.data) == ("message", "7", "next")


def run(response):
    stream = Stream(lambda text: text.replace("secret", "***"))
    prepared = PreparedRequest("GET", "http://localhost/feed", [("Accept", "text/event-stream")])
    transport = httpx.MockTransport(lambda _: response)
    run_events(stream, prepared, NetworkSettings(), True, True, None, 5, transport)
    return stream.read(0, 0)


def test_events_go_into_the_log_with_hidden_secrets():
    body = b"event: done\nid: 1\ndata: secret\n\n"
    events = run(httpx.Response(200, headers={"content-type": "text/event-stream"}, content=body))
    assert [item["kind"] for item in events] == ["open", "received"]
    assert events[1]["text"] == "***"
    assert (events[1]["event"], events[1]["id"]) == ("done", "1")


def test_an_ordinary_answer_is_shown_once():
    events = run(httpx.Response(401, json={"error": "no"}))
    assert [item["kind"] for item in events] == ["error", "received"]
    assert events[0]["text"] == "401 Unauthorized"
