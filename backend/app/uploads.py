"""Signed, stateless upload tickets for direct browser-to-storage uploads."""

from datetime import datetime, timedelta, timezone

import jwt

from .config import get_settings

_TYP = "sg-upload"


def create_upload_token(*, solution_id: str, asset_id: str, path: str, file_name: str, content_type: str, kind: str, size: int) -> str:
    s = get_settings()
    now = datetime.now(timezone.utc)
    payload = {
        "typ": _TYP,
        "sid": solution_id,
        "aid": asset_id,
        "path": path,
        "name": file_name,
        "ct": content_type,
        "kind": kind,
        "size": size,
        "iat": now,
        "exp": now + timedelta(minutes=s.upload_sas_expiry_minutes),
    }
    return jwt.encode(payload, s.secret_key, algorithm="HS256")


def read_upload_token(token: str) -> dict | None:
    try:
        data = jwt.decode(token, get_settings().secret_key, algorithms=["HS256"])
    except jwt.PyJWTError:
        return None
    return data if data.get("typ") == _TYP else None
