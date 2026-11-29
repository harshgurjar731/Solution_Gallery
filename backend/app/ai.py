"""Mistral AI integration for generating solution content."""

from __future__ import annotations

import json
import logging
from collections.abc import AsyncIterator

import httpx

from .config import get_settings
from .schemas import AIGenerateIn, AISuggestOut

log = logging.getLogger(__name__)

SYSTEM_PROMPT = """You are a senior solutions marketing writer and pre-sales architect.
You write polished, customer-facing solution descriptions for a solution showcase portal.
Output ONLY GitHub-flavoured Markdown (no preamble, no closing remarks, no code fences around the whole document).
Rules:
- Start with a short, compelling overview paragraph (no H1 title - the portal already shows the solution name).
- Use '##' section headings, e.g. Overview, The Challenge, Our Solution, Key Features, How It Works, Business Benefits, Technology, Who It's For.
- Use bullet lists with **bold lead-ins** for features and benefits.
- Where it helps, include a compact Markdown table (e.g. capability vs. benefit) - at most one table.
- Quantify outcomes only when the user supplied numbers; never invent statistics, customers or certifications.
- Keep sentences crisp, scannable and free of buzzword filler.
"""

LENGTH_HINT = {
    "short": "Aim for roughly 200-300 words.",
    "medium": "Aim for roughly 450-650 words.",
    "detailed": "Aim for roughly 900-1200 words with richer detail per section.",
}


class AIUnavailable(Exception):
    pass


def ai_enabled() -> bool:
    return bool(get_settings().mistral_api_key)


def _headers() -> dict[str, str]:
    s = get_settings()
    if not s.mistral_api_key:
        raise AIUnavailable("Mistral AI is not configured. Set MISTRAL_API_KEY.")
    return {"Authorization": f"Bearer {s.mistral_api_key}", "Content-Type": "application/json", "Accept": "application/json"}


def build_user_prompt(p: AIGenerateIn) -> str:
    fields = [
        ("Solution name", p.solution_name),
        ("Tagline", p.tagline),
        ("Problem / challenge addressed", p.problem),
        ("Target audience / industry", p.audience),
        ("Key features", p.features),
        ("Technology / architecture", p.technology),
        ("Business benefits / outcomes", p.benefits),
        ("Additional notes", p.notes),
    ]
    details = "\n".join(f"- {k}: {v.strip()}" for k, v in fields if v and v.strip())
    if p.mode == "improve" and p.existing_md:
        return (
            f"Improve and restructure the following solution description. Keep every factual claim, fix grammar, "
            f"improve flow and formatting. Tone: {p.tone}. {LENGTH_HINT[p.length]}\n\n"
            f"Context:\n{details}\n\n--- EXISTING DESCRIPTION ---\n{p.existing_md}"
        )
    return (
        f"Write the solution description using these details. Tone: {p.tone}. {LENGTH_HINT[p.length]}\n\n{details}"
    )


async def stream_description(p: AIGenerateIn) -> AsyncIterator[str]:
    s = get_settings()
    body = {
        "model": s.mistral_model,
        "temperature": 0.5,
        "stream": True,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": build_user_prompt(p)},
        ],
    }
    headers = _headers() | {"Accept": "text/event-stream"}
    timeout = httpx.Timeout(connect=10, read=120, write=30, pool=10)
    async with httpx.AsyncClient(timeout=timeout) as client:
        async with client.stream("POST", f"{s.mistral_api_base}/chat/completions", json=body, headers=headers) as resp:
            if resp.status_code != 200:
                text = (await resp.aread()).decode(errors="ignore")[:500]
                log.warning("Mistral error %s: %s", resp.status_code, text)
                raise AIUnavailable(f"Mistral API returned {resp.status_code}")
            async for line in resp.aiter_lines():
                if not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    break
                try:
                    chunk = json.loads(data)
                    delta = chunk["choices"][0].get("delta", {}).get("content")
                except (ValueError, KeyError, IndexError):
                    continue
                if delta:
                    yield delta


async def suggest_metadata(name: str, description: str) -> AISuggestOut:
    s = get_settings()
    body = {
        "model": s.mistral_model,
        "temperature": 0.3,
        "response_format": {"type": "json_object"},
        "messages": [
            {
                "role": "system",
                "content": "You return JSON only with keys: tagline (max 110 chars, punchy, no trailing period), "
                "industry (one short industry label, e.g. 'Banking & Finance'), tags (3-6 short lowercase tags).",
            },
            {"role": "user", "content": f"Solution: {name}\n\nDescription:\n{description[:6000]}"},
        ],
    }
    async with httpx.AsyncClient(timeout=60) as client:
        resp = await client.post(f"{s.mistral_api_base}/chat/completions", json=body, headers=_headers())
    if resp.status_code != 200:
        log.warning("Mistral error %s: %s", resp.status_code, resp.text[:500])
        raise AIUnavailable(f"Mistral API returned {resp.status_code}")
    try:
        content = resp.json()["choices"][0]["message"]["content"]
        data = json.loads(content)
        return AISuggestOut(
            tagline=str(data.get("tagline", ""))[:300],
            industry=str(data.get("industry", ""))[:120],
            tags=[str(t).strip().lower()[:40] for t in (data.get("tags") or []) if str(t).strip()][:8],
        )
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise AIUnavailable("Could not parse AI response") from exc
