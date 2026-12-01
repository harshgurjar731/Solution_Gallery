"""Access control, view computation and serialisation helpers."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from urllib.parse import parse_qs, urlparse

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from .models import ActivityLog, Asset, Project, Solution, SolutionGrant, User
from .schemas import AssetOut, GrantOut, ProjectBrief, SolutionAdminOut, SolutionCard, SolutionView
from .storage import get_storage, solution_prefix

_SLUG = re.compile(r"[^a-z0-9]+")


def slugify(value: str, max_len: int = 80) -> str:
    slug = _SLUG.sub("-", value.lower()).strip("-")[:max_len].strip("-")
    return slug or "item"


def unique_slug(db: Session, model, base: str, **scope) -> str:
    slug, i = base, 2
    while True:
        q = select(model.id).where(model.slug == slug)
        for k, v in scope.items():
            q = q.where(getattr(model, k) == v)
        if db.execute(q).first() is None:
            return slug
        slug = f"{base}-{i}"
        i += 1


# ---------------------------------------------------------------------------- embeds
def video_embed(url: str | None) -> tuple[str | None, str | None]:
    """Return (embed_url, thumbnail_url) for YouTube / Vimeo links."""
    if not url:
        return None, None
    try:
        p = urlparse(url)
    except ValueError:
        return None, None
    host = (p.hostname or "").lower().removeprefix("www.").removeprefix("m.")
    vid = None
    if host == "youtu.be":
        vid = p.path.lstrip("/").split("/")[0]
    elif host.endswith("youtube.com"):
        if p.path == "/watch":
            vid = parse_qs(p.query).get("v", [None])[0]
        elif p.path.startswith(("/embed/", "/shorts/", "/live/")):
            vid = p.path.split("/")[2]
    if vid and re.fullmatch(r"[A-Za-z0-9_-]{6,20}", vid):
        return f"https://www.youtube-nocookie.com/embed/{vid}?rel=0&modestbranding=1", f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
    if host.endswith("vimeo.com"):
        m = re.search(r"/(\d+)", p.path)
        if m:
            return f"https://player.vimeo.com/video/{m.group(1)}", None
    return None, None


# ---------------------------------------------------------------------------- serialisers
def asset_out(asset: Asset, *, allow_download: bool = True, admin: bool = False) -> AssetOut:
    storage = get_storage()
    url = download_url = thumb = embed = None
    if asset.blob_path:
        url = storage.url(asset.blob_path, download_name=asset.file_name, inline=True)
        if allow_download:
            download_url = storage.url(asset.blob_path, download_name=asset.file_name, inline=False)
    elif asset.external_url:
        url = asset.external_url
        embed, yt_thumb = video_embed(asset.external_url)
        thumb = yt_thumb
    if asset.thumbnail_path:
        thumb = storage.url(asset.thumbnail_path)
    elif asset.kind == "image" and url and asset.blob_path:
        thumb = url
    return AssetOut(
        id=asset.id,
        kind=asset.kind,
        title=asset.title,
        description=asset.description,
        file_name=asset.file_name,
        content_type=asset.content_type,
        size_bytes=asset.size_bytes or 0,
        duration_seconds=asset.duration_seconds,
        is_featured=asset.is_featured,
        sort_order=asset.sort_order,
        url=url,
        download_url=download_url,
        thumbnail_url=thumb,
        embed_url=embed,
        external_url=asset.external_url,
        blob_path=asset.blob_path if admin else None,
        created_at=asset.created_at,
    )


def project_brief(p: Project) -> ProjectBrief:
    return ProjectBrief(id=p.id, name=p.name, slug=p.slug, color=p.color)


def cover_url(solution: Solution, visible_assets: list[Asset] | None = None) -> str | None:
    storage = get_storage()
    if solution.cover_path:
        return storage.url(solution.cover_path)
    assets = visible_assets if visible_assets is not None else solution.assets
    ordered = sorted(assets, key=lambda a: (not a.is_featured, a.kind != "video", a.sort_order))
    for a in ordered:
        if a.thumbnail_path:
            return storage.url(a.thumbnail_path)
        if a.kind == "video" and a.external_url:
            _, t = video_embed(a.external_url)
            if t:
                return t
        if a.kind == "image" and a.blob_path:
            return storage.url(a.blob_path)
    return None


def grant_out(g: SolutionGrant) -> GrantOut:
    if g.user is not None:
        ptype, name, color, email = "user", g.user.full_name, None, g.user.email
    else:
        ptype, name, color, email = "role", g.role.name if g.role else "Unknown", g.role.color if g.role else None, None
    return GrantOut(
        id=g.id,
        user_id=g.user_id,
        role_id=g.role_id,
        show_description=g.show_description,
        show_try_url=g.show_try_url,
        allow_download=g.allow_download,
        asset_mode=g.asset_mode,
        asset_ids=list(g.asset_ids or []),
        principal_type=ptype,
        principal_name=name,
        principal_color=color,
        principal_email=email,
    )


def solution_admin_out(s: Solution) -> SolutionAdminOut:
    return SolutionAdminOut(
        id=s.id,
        name=s.name,
        slug=s.slug,
        tagline=s.tagline,
        description_md=s.description_md or "",
        industry=s.industry,
        tags=list(s.tags or []),
        try_url=s.try_url,
        status=s.status,
        project=project_brief(s.project),
        cover_url=cover_url(s),
        storage_prefix=solution_prefix(s.project.slug, s.slug),
        assets=[asset_out(a, admin=True) for a in s.assets],
        grants=[grant_out(g) for g in s.grants],
        created_at=s.created_at,
        updated_at=s.updated_at,
    )


# ---------------------------------------------------------------------------- access
@dataclass
class EffectiveView:
    show_description: bool = False
    show_try_url: bool = False
    allow_download: bool = False
    all_assets: bool = False
    asset_ids: set[str] = field(default_factory=set)

    @classmethod
    def full(cls) -> "EffectiveView":
        return cls(True, True, True, True, set())

    def merge(self, g: SolutionGrant) -> None:
        self.show_description |= g.show_description
        self.show_try_url |= g.show_try_url
        self.allow_download |= g.allow_download
        if g.asset_mode == "all":
            self.all_assets = True
        else:
            self.asset_ids.update(g.asset_ids or [])

    def visible(self, assets: list[Asset]) -> list[Asset]:
        if self.all_assets:
            return list(assets)
        return [a for a in assets if a.id in self.asset_ids]


def grants_for(solution: Solution, *, user: User | None = None, role_id: str | None = None) -> list[SolutionGrant]:
    if role_id:
        return [g for g in solution.grants if g.role_id == role_id]
    if user is None:
        return []
    role_ids = {r.id for r in user.roles}
    return [g for g in solution.grants if g.user_id == user.id or (g.role_id and g.role_id in role_ids)]


def effective_view(solution: Solution, user: User | None = None, *, role_id: str | None = None, as_admin: bool = False) -> EffectiveView | None:
    if as_admin:
        return EffectiveView.full()
    grants = grants_for(solution, user=user, role_id=role_id)
    if not grants:
        return None
    view = EffectiveView()
    for g in grants:
        view.merge(g)
    return view


def accessible_solutions_query(user: User | None = None, *, role_id: str | None = None):
    """The published solutions a user can see or, with `role_id`, what someone with only that role can see."""
    q = select(Solution).where(Solution.status == "published")
    if role_id is not None:
        return q.where(Solution.id.in_(select(SolutionGrant.solution_id).where(SolutionGrant.role_id == role_id)))
    if user is None:
        raise ValueError("Pass a user or a role_id")
    if user.is_admin:
        return q
    role_ids = [r.id for r in user.roles]
    conds = [SolutionGrant.user_id == user.id]
    if role_ids:
        conds.append(SolutionGrant.role_id.in_(role_ids))
    sub = select(SolutionGrant.solution_id).where(or_(*conds))
    return q.where(Solution.id.in_(sub))


def build_view(solution: Solution, view: EffectiveView) -> SolutionView:
    visible = view.visible(solution.assets)
    videos = [a for a in visible if a.kind == "video"]
    featured = next((a for a in videos if a.is_featured), videos[0] if videos else None)
    others = [a for a in videos if featured is None or a.id != featured.id]
    rest = [a for a in visible if a.kind != "video"]
    dl = view.allow_download
    return SolutionView(
        id=solution.id,
        name=solution.name,
        tagline=solution.tagline,
        description_md=solution.description_md if view.show_description else None,
        industry=solution.industry,
        tags=list(solution.tags or []),
        try_url=solution.try_url if view.show_try_url else None,
        project=project_brief(solution.project),
        cover_url=cover_url(solution, visible),
        allow_download=dl,
        featured_video=asset_out(featured, allow_download=dl) if featured else None,
        other_videos=[asset_out(a, allow_download=dl) for a in others],
        assets=[asset_out(a, allow_download=dl) for a in rest],
        updated_at=solution.updated_at,
    )


def solution_card(solution: Solution, view: EffectiveView) -> SolutionCard:
    visible = view.visible(solution.assets)
    return SolutionCard(
        id=solution.id,
        name=solution.name,
        slug=solution.slug,
        tagline=solution.tagline,
        industry=solution.industry,
        tags=list(solution.tags or []),
        status=solution.status,
        project=project_brief(solution.project),
        cover_url=cover_url(solution, visible),
        video_count=sum(1 for a in visible if a.kind == "video"),
        asset_count=sum(1 for a in visible if a.kind != "video"),
        has_try_url=bool(solution.try_url and view.show_try_url),
        updated_at=solution.updated_at,
    )


def log_activity(db: Session, user: User | None, action: str, *, solution_id: str | None = None, asset_id: str | None = None, detail: str | None = None) -> None:
    db.add(ActivityLog(user_id=user.id if user else None, action=action, solution_id=solution_id, asset_id=asset_id, detail=detail))
