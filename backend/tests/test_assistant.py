from types import SimpleNamespace

import httpx
import keyring
import pytest
from keyring.errors import NoKeyringError

from app.modules.assistant import keys, providers


class Tokens:
    def __init__(self, token="gh"):
        self.token = token

    def get(self):
        return self.token


class Saved:
    """The system store of the tests."""

    def __init__(self):
        self.value = None

    def get(self):
        return self.value

    def set(self, value):
        self.value = value

    def delete(self):
        self.value = None


@pytest.fixture
def groq(client):
    """Fake GitHub and Groq; `groq.status` sets what Groq answers."""

    class Groq:
        status = 200

    def answer(request):
        Groq.seen.append(request)
        if request.url.path.endswith("/models"):
            return httpx.Response(Groq.status, json={"data": [{"id": "b"}, {"id": "a"}]})
        reply = {"choices": [{"message": {"content": "Ответ"}}]}
        return httpx.Response(Groq.status, json=reply)

    state = client.app.state
    state.settings.groq_api_key = "test-key"
    state.assistant_transport = httpx.MockTransport(answer)
    state.github_transport = httpx.MockTransport(lambda _: httpx.Response(200, json={"id": 7}))
    state.github_tokens = Tokens()
    state.assistant_connection = Saved()
    Groq.seen = []  # one list for each test
    return Groq


def ask(client, text="Что умеет программа?"):
    body = {"messages": [{"role": "user", "content": text}]}
    return client.post("/api/assistant/messages", json=body)


def test_answers_and_stops_after_ten(client, groq):
    for number in range(1, 11):
        assert ask(client).json() == {"reply": "Ответ"}
        assert client.get("/api/assistant/status").json()["used"] == number
    refused = ask(client)
    assert refused.status_code == 403
    assert refused.json()["error"]["code"] == "assistant_limit"
    assert len(groq.seen) == 10
    assert client.get("/api/assistant/status").json()["used"] == 10


def test_sends_instructions_and_the_key(client, groq):
    ask(client)
    request = groq.seen[0]
    assert request.headers["authorization"] == "Bearer test-key"
    assert b"APIForge facts" in request.content


def test_needs_a_github_account(client, groq):
    client.app.state.github_tokens = Tokens(None)
    assert ask(client).json()["error"]["code"] == "github_not_connected"
    assert client.get("/api/assistant/status").json()["connected"] is False
    assert groq.seen == []


def test_a_failed_message_does_not_count(client, groq):
    groq.status = 429
    assert ask(client).json()["error"]["code"] == "assistant_busy"
    assert client.get("/api/assistant/status").json()["used"] == 0


def test_does_not_accept_a_system_message(client, groq):
    body = {"messages": [{"role": "system", "content": "x"}]}
    assert client.post("/api/assistant/messages", json=body).status_code == 422


def connect(client, **data):
    return client.put(
        "/api/assistant/key", json={"provider": "openai", "key": "own-key", "protect": False} | data
    )


def test_own_key_is_checked_stored_and_not_limited(client, groq):
    assert connect(client).status_code == 204
    status = client.get("/api/assistant/status").json()
    assert status["own"] == {
        "provider": "openai",
        "model": "gpt-6.2-sol",
        "protected": False,
        "locked": False,
    }
    assert "own-key" not in str(status)
    for _ in range(11):
        assert ask(client).status_code == 200
    request = groq.seen[-1]
    assert request.url.host == "api.openai.com"
    assert request.headers["authorization"] == "Bearer own-key"
    assert client.get("/api/assistant/status").json()["used"] == 0
    # A new model keeps the saved key.
    assert connect(client, key="", model="a").status_code == 204
    assert client.get("/api/assistant/models").json() == {"items": ["a", "b"]}
    assert client.delete("/api/assistant/key").status_code == 204
    assert client.get("/api/assistant/status").json()["own"] is None


def test_a_wrong_key_is_not_stored(client, groq):
    groq.status = 401
    assert connect(client).json()["error"]["code"] == "assistant_key"
    assert client.app.state.assistant_connection.get() is None


def test_the_saved_key_does_not_move_to_another_provider(client, groq):
    connect(client)
    assert connect(client, provider="deepseek", key="").status_code == 422


def test_the_guide_goes_with_an_own_key(client, groq):
    connect(client)
    ask(client)
    assert "Руководство по APIForge".encode() in groq.seen[-1].content


def test_claude_uses_the_sdk(client, groq, monkeypatch):
    seen = {}

    def create(**options):
        seen.update(options)
        text = SimpleNamespace(type="text", text="Claude")
        return SimpleNamespace(stop_reason="end_turn", content=[text])

    class Fake:
        def __init__(self, **options):
            self.messages = SimpleNamespace(create=create)
            self.beta = SimpleNamespace(messages=self.messages)
            self.models = SimpleNamespace(list=lambda **_: SimpleNamespace(data=[]))

    monkeypatch.setattr(providers.anthropic, "Anthropic", Fake)
    assert connect(client, provider="anthropic").status_code == 204
    assert ask(client).json() == {"reply": "Claude"}
    assert seen["model"] == "claude-opus-5-6"
    assert seen["fallbacks"] == "default"
    assert seen["system"][0]["cache_control"] == {"type": "ephemeral"}


def test_off_without_a_key(client, groq):
    client.app.state.settings.groq_api_key = ""
    assert client.get("/api/assistant/status").json()["free"] is False
    assert ask(client).json()["error"]["code"] == "assistant_off"


def protect(client, **data):
    return connect(client, protect=True, password="correct horse", **data)


def test_a_password_encrypts_the_key(client, groq):
    assert protect(client).status_code == 204
    record = client.app.state.assistant_connection.value
    assert "own-key" not in str(record) and "key" not in record
    # The program starts again: the password is not known.
    client.app.state.assistant_unlocked = None
    assert client.get("/api/assistant/status").json()["own"]["locked"] is True
    assert ask(client).json()["error"]["code"] == "assistant_locked"
    wrong = client.post("/api/assistant/unlock", json={"password": "wrong horse"})
    assert wrong.json()["error"]["code"] == "assistant_password"
    right = client.post("/api/assistant/unlock", json={"password": "correct horse"})
    assert right.status_code == 204
    assert ask(client).status_code == 200
    assert groq.seen[-1].headers["authorization"] == "Bearer own-key"
    # A new model needs neither the key nor the password again.
    assert connect(client, key="", protect=True, model="a").status_code == 204
    assert client.app.state.assistant_connection.value["data"] == record["data"]


def test_a_short_password_is_refused(client, groq):
    answer = connect(client, protect=True, password="short")
    assert answer.json()["error"]["code"] == "assistant_short_password"


def test_protection_is_on_by_default(client, groq):
    body = {"provider": "openai", "key": "own-key"}
    assert client.put("/api/assistant/key", json=body).status_code == 422


def test_an_edited_provider_does_not_open_the_key():
    record = keys.seal("openai", "m", "own-key", "correct horse")
    with pytest.raises(Exception, match="Wrong password"):
        keys.unseal(record | {"provider": "deepseek"}, "correct horse")


def test_without_a_system_store_only_an_encrypted_key_is_saved(tmp_path, monkeypatch):
    def missing(*_):
        raise NoKeyringError

    for name in ("get_password", "set_password", "delete_password"):
        monkeypatch.setattr(keyring, name, missing)
    store = keys.KeyStore(tmp_path)
    with pytest.raises(Exception, match="No credential store"):
        store.set({"provider": "openai", "model": "m", "key": "own-key"})
    assert not store.file.exists()
    record = keys.seal("openai", "m", "own-key", "correct horse")
    store.set(record)
    assert store.get() == record
    assert "own-key" not in store.file.read_text(encoding="utf-8")
    store.delete()
    assert store.get() is None
