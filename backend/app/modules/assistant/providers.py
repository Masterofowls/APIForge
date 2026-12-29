"""Calls to the AI providers. A key goes only to the address of its own provider."""

from typing import Any, Literal

import anthropic
import httpx

from app.core.errors import AppError

Provider = Literal["openai", "anthropic", "deepseek", "groq"]

# Providers with the chat completions interface of OpenAI.
ADDRESSES = {
    "openai": "https://api.openai.com/v1",
    "deepseek": "https://api.deepseek.com",
    "groq": "https://api.groq.com/openai/v1",
}
DEFAULT_MODELS: dict[str, str] = {
    "openai": "gpt-6.2-sol",
    "anthropic": "claude-opus-5-6",
    "deepseek": "deepseek-flash",
    "groq": "openai/gpt-oss-120b",
}
MAX_ANSWER = 4096

Messages = list[dict[str, str]]


def _failure(status: int) -> AppError:
    match status:
        case 401 | 403:
            return AppError(502, "assistant_key", "The provider did not accept the key")
        case 404:
            return AppError(502, "assistant_model", "The provider has no such model")
        case 429:
            return AppError(429, "assistant_busy", "The limit of the provider is reached")
        case _:
            return AppError(502, "assistant_failed", f"The provider answered {status}")


def _send(
    method: str, url: str, key: str, transport: httpx.BaseTransport | None, **options: Any
) -> Any:
    headers = {"Authorization": f"Bearer {key}"}
    try:
        with httpx.Client(timeout=60, transport=transport) as client:
            response = client.request(method, url, headers=headers, **options)
        if response.is_error:
            raise _failure(response.status_code)
        return response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise AppError(502, "assistant_failed", "The provider did not answer") from exc


def _claude(key: str, model: str, instructions: str, messages: Messages) -> str:
    client = anthropic.Anthropic(api_key=key, timeout=60, max_retries=1)
    options: dict[str, Any] = {
        "model": model,
        "max_tokens": MAX_ANSWER,
        # The instructions are the same in every message, so they are cached.
        "system": [{"type": "text", "text": instructions, "cache_control": {"type": "ephemeral"}}],
        "messages": messages,
    }
    if model == DEFAULT_MODELS["anthropic"]:
        # Other models reject these settings. A declined request goes to a fallback model.
        options |= {
            "output_config": {"effort": "low"},
            "betas": ["server-side-fallback-2026-07-01"],
            "fallbacks": "default",
        }
    try:
        create = client.beta.messages.create if "betas" in options else client.messages.create
        response = create(**options)
    except anthropic.APIStatusError as exc:
        raise _failure(exc.status_code) from exc
    except anthropic.APIError as exc:
        raise AppError(502, "assistant_failed", "The provider did not answer") from exc
    if response.stop_reason == "refusal":
        raise AppError(502, "assistant_refused", "The model declined to answer")
    return "".join(block.text for block in response.content if block.type == "text")


def chat(
    provider: str,
    key: str,
    model: str,
    instructions: str,
    messages: Messages,
    transport: httpx.BaseTransport | None,
) -> str:
    if provider == "anthropic":
        reply = _claude(key, model, instructions, messages)
    else:
        body: dict[str, Any] = {
            "model": model,
            "messages": [{"role": "system", "content": instructions}, *messages],
        }
        limit = "max_tokens" if provider == "deepseek" else "max_completion_tokens"
        body[limit] = MAX_ANSWER
        if provider == "groq":
            body |= {limit: 1024, "reasoning_effort": "low"}
        data = _send("POST", f"{ADDRESSES[provider]}/chat/completions", key, transport, json=body)
        try:
            reply = data["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as exc:
            raise AppError(502, "assistant_failed", "Unexpected answer") from exc
    if not reply:
        raise AppError(502, "assistant_failed", "The provider sent an empty answer")
    return reply


def models(provider: str, key: str, transport: httpx.BaseTransport | None) -> list[str]:
    """The models of the account. It also shows that the key works."""
    if provider == "anthropic":
        try:
            client = anthropic.Anthropic(api_key=key, timeout=30, max_retries=1)
            return sorted(model.id for model in client.models.list(limit=100).data)
        except anthropic.APIStatusError as exc:
            raise _failure(exc.status_code) from exc
        except anthropic.APIError as exc:
            raise AppError(502, "assistant_failed", "The provider did not answer") from exc
    data = _send("GET", f"{ADDRESSES[provider]}/models", key, transport)
    try:
        return sorted(item["id"] for item in data["data"])
    except (KeyError, TypeError) as exc:
        raise AppError(502, "assistant_failed", "Unexpected answer") from exc
