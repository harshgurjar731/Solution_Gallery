"""Symmetric encryption for secrets stored in the database (e.g. storage connection strings).

The key is derived from SECRET_KEY, so rotating SECRET_KEY makes stored secrets unreadable;
the UI then asks the administrator to re-enter them.
"""

import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken

from .config import get_settings


def _fernet() -> Fernet:
    digest = hashlib.sha256(f"solution-gallery:settings:{get_settings().secret_key}".encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_secret(value: str) -> str:
    return _fernet().encrypt(value.encode("utf-8")).decode()


def decrypt_secret(token: str) -> str | None:
    try:
        return _fernet().decrypt(token.encode()).decode("utf-8")
    except (InvalidToken, ValueError):
        return None
