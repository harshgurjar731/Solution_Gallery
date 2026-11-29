"""Receiver for direct uploads when the *local* storage backend is active (development).

With Azure Blob Storage the browser uploads straight to the storage account and never hits this route.
"""

import os

from fastapi import APIRouter, Depends, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from ..deps import require_admin
from ..models import User
from ..storage import LocalStorage, get_storage
from ..uploads import read_upload_token

router = APIRouter(prefix="/api/uploads", tags=["uploads"])


@router.put("/local", status_code=201)
async def local_put(request: Request, token: str, _: User = Depends(require_admin)):
    claims = read_upload_token(token)
    if not claims:
        raise HTTPException(403, "Upload ticket is invalid or expired")
    storage = get_storage()
    if not isinstance(storage, LocalStorage):
        raise HTTPException(400, "Direct uploads go to Azure Blob Storage for this deployment")
    limit = int(claims["size"] * 1.01) + 1024
    full = storage.local_path(claims["path"])
    os.makedirs(os.path.dirname(full), exist_ok=True)
    written = 0
    fh = await run_in_threadpool(open, full, "wb")
    try:
        async for chunk in request.stream():
            written += len(chunk)
            if written > limit:
                raise HTTPException(413, "Upload exceeds the declared size")
            await run_in_threadpool(fh.write, chunk)
    except BaseException:
        fh.close()
        os.remove(full)
        raise
    fh.close()
    return {"size": written}
