"""Ready-to-run code for a prepared request."""

import json
import shlex
from collections.abc import Callable
from dataclasses import dataclass

from app.engine.executor import LocalFile, PreparedRequest
from app.engine.spec import RequestOptions


@dataclass(frozen=True)
class CodeRequest:
    method: str
    url: str
    headers: list[tuple[str, str]]
    text: str | None
    file: str | None
    # A form field holds either a text or the name of a file.
    parts: list[tuple[str, str | None, str | None]] | None
    options: RequestOptions


def describe(
    prepared: PreparedRequest, options: RequestOptions, mask: Callable[[str], str]
) -> CodeRequest:
    return CodeRequest(
        method=prepared.method,
        url=mask(prepared.url),
        headers=[(mask(name), mask(value)) for name, value in prepared.headers],
        text=None if prepared.content is None else mask(prepared.content.decode()),
        file=prepared.file.name if prepared.file else None,
        parts=None
        if prepared.parts is None
        else [
            (mask(name), None, part.name)
            if isinstance(part, LocalFile)
            else (mask(name), mask(part), None)
            for name, part in prepared.parts
        ],
        options=options,
    )


def _curl(request: CodeRequest) -> str:
    has_body = request.text is not None or request.file is not None or request.parts
    lines = [f"curl {shlex.quote(request.url)}"]
    if request.method == "HEAD":
        lines[0] = f"curl --head {shlex.quote(request.url)}"
    elif request.method != ("POST" if has_body else "GET"):
        lines[0] = f"curl -X {request.method} {shlex.quote(request.url)}"
    lines += [f"-H {shlex.quote(f'{name}: {value}')}" for name, value in request.headers]
    if request.text is not None:
        lines.append(f"--data-raw {shlex.quote(request.text)}")
    if request.file is not None:
        lines.append(f"--data-binary {shlex.quote(f'@{request.file}')}")
    for name, value, file in request.parts or []:
        option = "--form-string" if file is None else "-F"
        field = f"{name}={value}" if file is None else f"{name}=@{file}"
        lines.append(f"{option} {shlex.quote(field)}")
    if request.options.follow_redirects:
        lines.append("--location")
    if not request.options.verify_tls:
        lines.append("--insecure")
    return " \\\n  ".join(lines)


def _powershell(request: CodeRequest) -> str:
    def quote(text: str) -> str:
        return "'" + text.replace("'", "''") + "'"

    known = {"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"}
    method = "Method" if request.method in known else "CustomMethod"
    before = []
    lines = ["Invoke-WebRequest", f"-Uri {quote(request.url)}", f"-{method} {request.method}"]
    headers = [item for item in request.headers if item[0].lower() != "content-type"]
    if headers:
        rows = [f"  {quote(name)} = {quote(value)}" for name, value in headers]
        before += ["$headers = @{", *rows, "}"]
        lines.append("-Headers $headers")
    lines += [
        f"-ContentType {quote(value)}"
        for name, value in request.headers
        if name.lower() == "content-type"
    ]
    if request.text is not None:
        lines.append(f"-Body {quote(request.text)}")
    if request.file is not None:
        lines.append(f"-InFile {quote(request.file)}")
    if request.parts:
        rows = [
            f"  {quote(name)} = "
            + (quote(value or "") if file is None else f"Get-Item {quote(file)}")
            for name, value, file in request.parts
        ]
        before += ["$form = @{", *rows, "}"]
        lines.append("-Form $form")
    if not request.options.follow_redirects:
        lines.append("-MaximumRedirection 0")
    if not request.options.verify_tls:
        lines.append("-SkipCertificateCheck")
    return "\n".join([*before, " `\n  ".join(lines)])


def _python(request: CodeRequest) -> str:
    lines = [f"    {request.method!r},", f"    {request.url!r},"]
    if request.headers:
        lines += ["    headers={"]
        lines += [f"        {name!r}: {value!r}," for name, value in request.headers]
        lines += ["    },"]
    if request.text is not None:
        lines.append(f"    data={request.text!r}.encode(),")
    if request.file is not None:
        lines.append(f"    data=open({request.file!r}, 'rb'),")
    if request.parts:
        lines.append("    files=[")
        for name, value, file in request.parts:
            content = f"(None, {value!r})" if file is None else f"open({file!r}, 'rb')"
            lines.append(f"        ({name!r}, {content}),")
        lines.append("    ],")
    lines.append(f"    timeout={request.options.timeout_ms / 1000:g},")
    if not request.options.follow_redirects:
        lines.append("    allow_redirects=False,")
    if not request.options.verify_tls:
        lines.append("    verify=False,")
    body = "\n".join(lines)
    return (
        f"import requests\n\nresponse = requests.request(\n{body}\n)\n"
        "print(response.status_code)\nprint(response.text)"
    )


def _javascript(request: CodeRequest) -> str:
    def quote(text: str) -> str:
        return json.dumps(text, ensure_ascii=False)

    before = []
    lines = [f"  method: {quote(request.method)},"]
    if request.headers:
        lines.append("  headers: {")
        lines += [f"    {quote(name)}: {quote(value)}," for name, value in request.headers]
        lines.append("  },")
    if request.text is not None:
        lines.append(f"  body: {quote(request.text)},")
    files = "document.querySelector('input[type=file]').files"
    if request.file is not None:
        lines.append(f"  body: {files}[0], // {quote(request.file)}")
    if request.parts:
        before.append("const form = new FormData();")
        index = 0
        for name, value, file in request.parts:
            if file is None:
                before.append(f"form.append({quote(name)}, {quote(value or '')});")
            else:
                before.append(f"form.append({quote(name)}, {files}[{index}]); // {quote(file)}")
                index += 1
        lines.append("  body: form,")
    if not request.options.follow_redirects:
        lines.append('  redirect: "manual",')
    call = "\n".join(lines)
    return "\n".join(
        [
            *before,
            f"const response = await fetch({quote(request.url)}, {{\n{call}\n}});",
            "console.log(response.status, await response.text());",
        ]
    )


GENERATORS: dict[str, Callable[[CodeRequest], str]] = {
    "curl": _curl,
    "powershell": _powershell,
    "python": _python,
    "javascript": _javascript,
}
