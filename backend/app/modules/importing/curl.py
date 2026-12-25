"""A cURL command, as copied from browser developer tools or documentation -> RequestSpec."""

import json
import re
from dataclasses import dataclass, field
from urllib.parse import parse_qsl, quote

from pydantic import ValidationError

from app.core.errors import AppError
from app.engine.spec import RequestSpec

_SHORT_WITH_VALUE = set("XHdFuAebomxTwcKEYyCDrtPQUz")
_LONG_NAMES = {
    "X": "request",
    "H": "header",
    "d": "data",
    "F": "form",
    "u": "user",
    "A": "user-agent",
    "e": "referer",
    "b": "cookie",
    "m": "max-time",
    "T": "upload-file",
    "G": "get",
    "I": "head",
    "k": "insecure",
}
_LONG_WITH_VALUE = {
    *[
        "request",
        "header",
        "data",
        "data-raw",
        "data-ascii",
        "data-binary",
        "data-urlencode",
        "json",
        "form",
    ],
    *[
        "form-string",
        "user",
        "user-agent",
        "referer",
        "cookie",
        "max-time",
        "upload-file",
        "url",
        "oauth2-bearer",
    ],
    *[
        "output",
        "proxy",
        "write-out",
        "cookie-jar",
        "config",
        "cert",
        "key",
        "cacert",
        "capath",
        "connect-timeout",
    ],
    *[
        "retry",
        "retry-delay",
        "retry-max-time",
        "resolve",
        "interface",
        "limit-rate",
        "range",
        "max-redirs",
    ],
    *[
        "ciphers",
        "tls-max",
        "proto",
        "proxy-user",
        "noproxy",
        "dump-header",
        "aws-sigv4",
        "connect-to",
    ],
}
_ESCAPES = {"n": "\n", "t": "\t", "r": "\r", "0": "\0", "a": "\a", "b": "\b", "f": "\f", "v": "\v"}


def _invalid(message: str) -> AppError:
    return AppError(422, "invalid_curl", message)


def _from_cmd(command: str) -> str:
    """Windows command prompt: ^ escapes the next character, and at the end of a line joins it."""
    joined = re.sub(r"\^\r?\n(\r?\n)?", lambda match: "\n" if match.group(1) else " ", command)
    return re.sub(r"\^(.)", r"\1", joined)


def _ansi_c(text: str, start: int) -> tuple[str, int]:
    """Reads $'...' that begins before `start`; returns the text and the index after it."""
    result = []
    index = start
    while index < len(text):
        char = text[index]
        if char == "'":
            return "".join(result), index + 1
        if char != "\\":
            result.append(char)
            index += 1
            continue
        code = re.compile(r"\\(?:x([0-9a-fA-F]{1,2})|u([0-9a-fA-F]{1,4}))").match(text, index)
        if code:
            result.append(chr(int(code.group(1) or code.group(2), 16)))
            index = code.end()
        else:
            following = text[index + 1 : index + 2]
            result.append(_ESCAPES.get(following, following))
            index += 2
    raise _invalid("A quote is not closed")


def split_command(command: str) -> list[str]:
    if re.search(r'\^"|\^\r?\n', command):
        command = _from_cmd(command)
    words: list[str] = []
    word: list[str] | None = None
    index = 0
    while index < len(command):
        char = command[index]
        if char == "\\":
            following = command[index + 1 : index + 2]
            skipped = 3 if command[index + 1 : index + 3] == "\r\n" else 2
            if following not in ("\n", "\r", ""):
                word = [*(word or []), following]
            index += skipped
        elif char.isspace():
            if word is not None:
                words.append("".join(word))
                word = None
            index += 1
        elif char == "'" or command.startswith("$'", index):
            if char == "$":
                part, index = _ansi_c(command, index + 2)
            else:
                end = command.find("'", index + 1)
                if end < 0:
                    raise _invalid("A quote is not closed")
                part, index = command[index + 1 : end], end + 1
            word = [*(word or []), part]
        elif char == '"':
            match = re.compile(r'"((?:[^"\\]|\\.)*)"', re.DOTALL).match(command, index)
            if not match:
                raise _invalid("A quote is not closed")
            part = re.sub(r'\\(["\\$`]|\n)', lambda m: m[1].strip("\n"), match.group(1))
            word = [*(word or []), part]
            index = match.end()
        else:
            word = [*(word or []), char]
            index += 1
    if word is not None:
        words.append("".join(word))
    return words


@dataclass
class _Command:
    urls: list[str] = field(default_factory=list)
    values: dict[str, str] = field(default_factory=dict)
    flags: set[str] = field(default_factory=set)
    headers: list[tuple[str, str]] = field(default_factory=list)
    data: list[str] = field(default_factory=list)
    form: list[tuple[str, str]] = field(default_factory=list)
    files: int = 0


def _apply(command: _Command, name: str, value: str) -> None:
    match name:
        case "url":
            command.urls.append(value)
        case "header":
            key, separator, text = value.partition(":")
            if separator and text.strip():
                command.headers.append((key.strip(), text.strip()))
        case "json":
            command.data.append(value)
            command.flags.add("json")
        case "data" | "data-ascii" | "data-binary" if value.startswith("@"):
            command.files += 1
            command.flags.add("file")
        case "data" | "data-ascii":
            command.data.append(value.replace("\r", "").replace("\n", ""))
        case "data-raw" | "data-binary":
            command.data.append(value)
        case "data-urlencode":
            key, separator, text = value.partition("=")
            encoded = quote(text if separator else key, safe="")
            command.data.append(f"{key}={encoded}" if separator and key else encoded)
        case "form" | "form-string":
            command.form.append((name, value))
        case "upload-file":
            command.files += 1
            command.flags |= {"file", "put"}
        case "user-agent":
            command.headers.append(("User-Agent", value))
        case "referer":
            command.headers.append(("Referer", value))
        case "cookie" if "=" in value:
            command.headers.append(("Cookie", value))
        case _:
            command.values[name] = value


def _read(words: list[str]) -> _Command:
    command = _Command()
    rest = iter(words)

    def following(option: str) -> str:
        value = next(rest, None)
        if value is None:
            raise _invalid(f"{option} has no value")
        return value

    for word in rest:
        if word.startswith("--") and len(word) > 2:
            name = word[2:]
            if name in _LONG_WITH_VALUE:
                _apply(command, name, following(word))
            else:
                command.flags.add(name)
        elif word.startswith("-") and len(word) > 1:
            for position, letter in enumerate(word[1:], start=2):
                name = _LONG_NAMES.get(letter, letter)
                if letter in _SHORT_WITH_VALUE:
                    _apply(command, name, word[position:] or following(word))
                    break
                command.flags.add(name)
        else:
            command.urls.append(word)
    return command


def _form_fields(command: _Command) -> list[dict[str, object]]:
    fields: list[dict[str, object]] = []
    for option, item in command.form:
        key, _, value = item.partition("=")
        if option == "form" and value.startswith("@"):
            command.files += 1
            fields.append({"key": key, "type": "file"})
        else:
            fields.append({"key": key, "value": value})
    return fields


def _body(command: _Command, content_type: str) -> dict[str, object]:
    if command.form:
        return {"mode": "multipart", "fields": _form_fields(command)}
    if "file" in command.flags:
        return {"mode": "file"}
    if not command.data:
        return {}
    text = ("" if "json" in command.flags else "&").join(command.data)
    if "json" in command.flags or "json" in content_type:
        return {"mode": "json", "text": text}
    if "xml" in content_type:
        return {"mode": "xml", "text": text}
    if "yaml" in content_type:
        return {"mode": "yaml", "text": text}
    if not content_type or "x-www-form-urlencoded" in content_type:
        try:
            json.loads(text)
        except ValueError:
            pairs = parse_qsl(text, keep_blank_values=True)
            if len(pairs) == text.count("&") + 1 and "=" in text:
                return {
                    "mode": "form",
                    "fields": [{"key": key, "value": value} for key, value in pairs],
                }
        else:
            return {"mode": "json", "text": text}
    return {"mode": "text", "text": text}


def _auth(command: _Command) -> dict[str, str]:
    if user := command.values.get("user"):
        username, _, password = user.partition(":")
        return {"type": "basic", "username": username, "password": password}
    if token := command.values.get("oauth2-bearer"):
        return {"type": "bearer", "token": token}
    for item in command.headers:
        scheme, _, token = item[1].partition(" ")
        if item[0].lower() == "authorization" and scheme.lower() == "bearer" and token.strip():
            command.headers.remove(item)
            return {"type": "bearer", "token": token.strip()}
    return {}


def parse_curl(text: str) -> tuple[RequestSpec, int]:
    """Returns the request and the number of files that have to be chosen again."""
    words = split_command(text.strip())
    if not words or words[0].lower() not in ("curl", "curl.exe"):
        raise _invalid("The command does not start with curl")
    command = _read(words[1:])
    if not command.urls:
        raise _invalid("The command has no URL")
    url = command.urls[0]
    if "get" in command.flags and command.data:
        url += ("&" if "?" in url else "?") + "&".join(command.data)
        command.data = []

    content_type = next((v for k, v in command.headers if k.lower() == "content-type"), "").lower()
    auth = _auth(command)
    body = _body(command, content_type)
    if content_type == "application/json" or body.get("mode") == "multipart":
        command.headers = [i for i in command.headers if i[0].lower() != "content-type"]
    default = "PUT" if "put" in command.flags else "POST" if body else "GET"
    if "head" in command.flags:
        default = "HEAD"
    options: dict[str, object] = {"verify_tls": "insecure" not in command.flags}
    try:
        if timeout := command.values.get("max-time"):
            options["timeout_ms"] = min(600_000, max(100, int(float(timeout) * 1000)))
        spec = RequestSpec.model_validate(
            {
                "method": command.values.get("request", default),
                "url": url,
                "headers": [{"key": key, "value": value} for key, value in command.headers],
                "body": body,
                "auth": auth,
                "options": options,
            }
        )
    except (ValidationError, ValueError, OverflowError) as exc:
        raise _invalid("The command has invalid values") from exc
    return spec, command.files
