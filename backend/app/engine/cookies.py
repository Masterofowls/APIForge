"""The cookie jar of a project, stored between requests."""

from collections.abc import Mapping
from http.cookiejar import Cookie, CookieJar
from typing import Any


def load_jar(stored: list[Mapping[str, Any]]) -> CookieJar:
    jar = CookieJar()
    for item in stored:
        domain = item["domain"]
        jar.set_cookie(
            Cookie(
                version=0,
                name=item["name"],
                value=item["value"],
                port=None,
                port_specified=False,
                domain=domain,
                domain_specified=domain.startswith("."),
                domain_initial_dot=domain.startswith("."),
                path=item["path"],
                path_specified=True,
                secure=item.get("secure", False),
                expires=item.get("expires"),
                discard=item.get("expires") is None,
                comment=None,
                comment_url=None,
                rest={},
            )
        )
    jar.clear_expired_cookies()
    return jar


def dump_jar(jar: CookieJar) -> list[dict[str, Any]]:
    return [
        {
            "name": cookie.name,
            "value": cookie.value or "",
            "domain": cookie.domain,
            "path": cookie.path,
            "secure": cookie.secure,
            "expires": cookie.expires,
        }
        for cookie in jar
    ]
