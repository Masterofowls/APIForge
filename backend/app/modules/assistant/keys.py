"""The connection of the user to an AI provider.

The record is kept in the system store, or in a private file where there is no store.
A password encrypts the key: Argon2id makes the encryption key, AES-GCM encrypts.
"""

import base64
import contextlib
import json
import os
from pathlib import Path
from typing import NotRequired, TypedDict

import keyring
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.argon2 import Argon2id
from keyring.errors import KeyringError, PasswordDeleteError

from app.core.errors import AppError

SERVICE = "APIForge assistant"
MIN_PASSWORD = 8


class Record(TypedDict):
    provider: str
    model: str
    # Either the key itself, or the three parts of the encrypted key.
    key: NotRequired[str]
    salt: NotRequired[str]
    nonce: NotRequired[str]
    data: NotRequired[str]


def _cipher(password: str, salt: bytes) -> AESGCM:
    # The second recommended set of RFC 9106: 64 MiB and three passes.
    kdf = Argon2id(salt=salt, length=32, iterations=3, lanes=4, memory_cost=64 * 1024)
    return AESGCM(kdf.derive(password.encode()))


def seal(provider: str, model: str, key: str, password: str) -> Record:
    salt, nonce = os.urandom(16), os.urandom(12)
    # The provider is signed, so an edited record cannot send the key to another one.
    data = _cipher(password, salt).encrypt(nonce, key.encode(), provider.encode())
    parts = (base64.b64encode(part).decode() for part in (salt, nonce, data))
    salt_text, nonce_text, data_text = parts
    return Record(provider=provider, model=model, salt=salt_text, nonce=nonce_text, data=data_text)


def unseal(record: Record, password: str) -> str:
    try:
        salt, nonce, data = (base64.b64decode(record[name]) for name in ("salt", "nonce", "data"))
        return _cipher(password, salt).decrypt(nonce, data, record["provider"].encode()).decode()
    except (InvalidTag, KeyError, ValueError) as exc:
        raise AppError(403, "assistant_password", "Wrong password") from exc


class KeyStore:
    def __init__(self, data_dir: Path) -> None:
        self.account = str(data_dir)
        self.file = data_dir / "assistant.key"

    def get(self) -> Record | None:
        saved = None
        with contextlib.suppress(KeyringError):
            saved = keyring.get_password(SERVICE, self.account)
        if not saved and self.file.is_file():
            saved = self.file.read_text(encoding="utf-8")
        return json.loads(saved) if saved else None

    def set(self, record: Record) -> None:
        text = json.dumps(record)
        try:
            keyring.set_password(SERVICE, self.account, text)
        except KeyringError as exc:
            # A key without encryption never goes to a file.
            if "data" not in record:
                raise AppError(500, "assistant_no_store", "No credential store") from exc
            self.file.parent.mkdir(parents=True, exist_ok=True)
            handle = os.open(self.file, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(handle, "w", encoding="utf-8") as file:
                file.write(text)
        else:
            self.file.unlink(missing_ok=True)

    def delete(self) -> None:
        with contextlib.suppress(PasswordDeleteError, KeyringError):
            keyring.delete_password(SERVICE, self.account)
        self.file.unlink(missing_ok=True)
