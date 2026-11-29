from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .. import ai
from ..config import get_settings
from ..deps import require_admin
from ..models import User
from ..schemas import AIGenerateIn, AISuggestOut

router = APIRouter(prefix="/api/admin/ai", tags=["admin: ai"])


class SuggestIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description_md: str = Field(min_length=20)


@router.get("/status")
def status(_: User = Depends(require_admin)):
    return {"enabled": ai.ai_enabled(), "model": get_settings().mistral_model, "provider": "Mistral AI"}


@router.post("/generate")
async def generate(body: AIGenerateIn, _: User = Depends(require_admin)):
    if not ai.ai_enabled():
        raise HTTPException(503, "Mistral AI is not configured. Ask your administrator to set MISTRAL_API_KEY.")
    stream = ai.stream_description(body)
    # Pull the first chunk eagerly so upstream errors become proper HTTP errors
    try:
        first = await anext(stream)
    except StopAsyncIteration:
        first = ""
    except ai.AIUnavailable as exc:
        raise HTTPException(502, str(exc))

    async def body_iter():
        yield first
        try:
            async for chunk in stream:
                yield chunk
        except Exception:  # connection dropped mid-stream
            yield "\n\n> ⚠️ Generation was interrupted. Please try again."

    return StreamingResponse(body_iter(), media_type="text/plain; charset=utf-8", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.post("/suggest", response_model=AISuggestOut)
async def suggest(body: SuggestIn, _: User = Depends(require_admin)):
    try:
        return await ai.suggest_metadata(body.name, body.description_md)
    except ai.AIUnavailable as exc:
        raise HTTPException(503 if not ai.ai_enabled() else 502, str(exc))
