"""Serves signed URLs for the local filesystem storage backend (development only).

In production (Azure) the browser fetches content directly from Blob Storage using SAS URLs.
"""

import mimetypes
import os
from urllib.parse import quote

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from ..storage import LocalStorage, get_storage

router = APIRouter(tags=["files"])

SAFE_INLINE = {"application/pdf", "image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"}


@router.get("/api/files/{path:path}")
def serve_file(path: str, exp: int, sig: str, d: str = ""):
    storage = get_storage()
    if not isinstance(storage, LocalStorage):
        raise HTTPException(404)
    if not storage.verify(path, exp, d, sig):
        raise HTTPException(403, "Link expired or invalid")
    try:
        full = storage.local_path(path)
    except ValueError:
        raise HTTPException(400)
    if not os.path.isfile(full):
        raise HTTPException(404)
    headers = {"Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff"}
    media_type = mimetypes.guess_type(full)[0] or "application/octet-stream"
    if not (media_type in SAFE_INLINE or media_type.split("/")[0] in {"video", "audio"}):
        # Never let user-supplied files (e.g. SVG, XML, text) run script in our origin
        headers["Content-Security-Policy"] = "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'"
    if d:
        mode, name = d[:2], d[2:]
        kind = "attachment" if mode == "a:" else "inline"
        ascii_name = name.encode("ascii", "ignore").decode() or "download"
        headers["Content-Disposition"] = f"{kind}; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(name)}"
    return FileResponse(full, media_type=media_type, headers=headers)
