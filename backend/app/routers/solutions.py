import logging
import mimetypes
import os
import tempfile
import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..database import SessionLocal, get_db
from ..deps import require_admin
from ..models import Asset, Project, Role, Solution, SolutionGrant, User
from ..schemas import (
    AssetLinkIn,
    AssetOrderIn,
    AssetOut,
    AssetUpdate,
    BulkAccessIn,
    BulkAccessOut,
    GrantOut,
    GrantsReplaceIn,
    SolutionAdminOut,
    SolutionCard,
    SolutionIn,
    SolutionUpdate,
    SolutionView,
)
from ..services import (
    EffectiveView,
    asset_out,
    build_view,
    effective_view,
    grant_out,
    log_activity,
    slugify,
    solution_admin_out,
    solution_card,
    unique_slug,
)
from ..storage import (
    asset_blob_path,
    cover_blob_path,
    description_blob_path,
    get_storage,
    solution_prefix,
    thumbnail_blob_path,
)
from ..thumbnails import OFFICE_EXTS, make_thumbnail, office_thumbnail
from ..uploads import create_upload_token, read_upload_token

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/admin", tags=["admin: solutions & assets"])

BLOCKED_EXTS = {".exe", ".bat", ".cmd", ".com", ".msi", ".sh", ".ps1", ".vbs", ".scr", ".dll", ".jar", ".html", ".htm", ".js"}
PRESENTATION_EXTS = {".ppt", ".pptx", ".pps", ".ppsx", ".key", ".odp", ".potx"}
DOCUMENT_EXTS = {".pdf", ".doc", ".docx", ".md", ".txt", ".rtf", ".odt", ".xls", ".xlsx", ".csv", ".json"}


def detect_kind(filename: str, content_type: str | None) -> str:
    ext = os.path.splitext(filename.lower())[1]
    ct = (content_type or "").lower()
    if ct.startswith("video/") or ext in {".mp4", ".webm", ".mov", ".m4v", ".mkv", ".ogv"}:
        return "video"
    if ext in PRESENTATION_EXTS or "presentation" in ct or "powerpoint" in ct:
        return "presentation"
    if ct.startswith("image/") or ext in {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".avif"}:
        return "image"
    if ext in DOCUMENT_EXTS or ct in {"application/pdf", "text/markdown", "text/plain"}:
        return "document"
    return "other"


def _solution(db: Session, sid: str) -> Solution:
    s = db.get(Solution, sid)
    if not s:
        raise HTTPException(404, "Solution not found")
    return s


def _asset(db: Session, aid: str) -> Asset:
    a = db.get(Asset, aid)
    if not a:
        raise HTTPException(404, "Asset not found")
    return a


def _store_description(s: Solution) -> None:
    try:
        get_storage().upload_bytes(
            description_blob_path(s.project.slug, s.slug), (s.description_md or "").encode("utf-8"), "text/markdown; charset=utf-8"
        )
    except Exception:
        log.exception("Failed to persist description.md for solution %s", s.id)


def _file_size(upload: UploadFile) -> int:
    f = upload.file
    f.seek(0, os.SEEK_END)
    size = f.tell()
    f.seek(0)
    return size


# ---------------------------------------------------------------------------- solutions
@router.get("/solutions", response_model=list[SolutionCard])
def list_solutions(project_id: str | None = None, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    q = select(Solution).order_by(Solution.updated_at.desc())
    if project_id:
        q = q.where(Solution.project_id == project_id)
    return [solution_card(s, EffectiveView.full()) for s in db.execute(q).scalars()]


@router.post("/solutions", response_model=SolutionAdminOut, status_code=201)
def create_solution(body: SolutionIn, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    project = db.get(Project, body.project_id)
    if not project:
        raise HTTPException(400, "Project not found")
    data = body.model_dump()
    data["tags"] = sorted({t.strip().lower() for t in data["tags"] if t.strip()})
    s = Solution(**data, slug=unique_slug(db, Solution, slugify(body.name), project_id=project.id), created_by=admin.id)
    db.add(s)
    db.flush()
    db.refresh(s)
    _store_description(s)
    log_activity(db, admin, "solution_created", solution_id=s.id, detail=s.name)
    db.commit()
    return solution_admin_out(s)


@router.get("/solutions/{sid}", response_model=SolutionAdminOut)
def get_solution(sid: str, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    return solution_admin_out(_solution(db, sid))


@router.patch("/solutions/{sid}", response_model=SolutionAdminOut)
def update_solution(sid: str, body: SolutionUpdate, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    s = _solution(db, sid)
    data = body.model_dump(exclude_unset=True)
    if "tags" in data and data["tags"] is not None:
        data["tags"] = sorted({t.strip().lower() for t in data["tags"] if t.strip()})
    if "try_url" in data:
        data["try_url"] = data["try_url"] or None
    for k, v in data.items():
        setattr(s, k, v)
    if "description_md" in data:
        _store_description(s)
    log_activity(db, admin, "solution_updated", solution_id=s.id, detail=s.name)
    db.commit()
    db.refresh(s)
    return solution_admin_out(s)


@router.delete("/solutions/{sid}", status_code=204)
def delete_solution(sid: str, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    s = _solution(db, sid)
    prefix = solution_prefix(s.project.slug, s.slug)
    log_activity(db, admin, "solution_deleted", detail=s.name)
    db.delete(s)
    db.commit()
    get_storage().delete_prefix(prefix)


@router.post("/solutions/{sid}/cover", response_model=SolutionAdminOut)
def upload_cover(sid: str, file: UploadFile = File(...), db: Session = Depends(get_db), _: User = Depends(require_admin)):
    s = _solution(db, sid)
    thumb = make_thumbnail(file.file.read(), (1280, 720))
    if not thumb:
        raise HTTPException(400, "Unsupported image file")
    storage = get_storage()
    if s.cover_path:
        storage.delete(s.cover_path)
    s.cover_path = cover_blob_path(s.project.slug, s.slug, uuid.uuid4().hex[:12])
    storage.upload_bytes(s.cover_path, thumb, "image/jpeg")
    db.commit()
    return solution_admin_out(s)


@router.delete("/solutions/{sid}/cover", response_model=SolutionAdminOut)
def delete_cover(sid: str, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    s = _solution(db, sid)
    if s.cover_path:
        get_storage().delete(s.cover_path)
        s.cover_path = None
        db.commit()
    return solution_admin_out(s)


# ---------------------------------------------------------------------------- assets
@router.post("/solutions/{sid}/assets", response_model=AssetOut, status_code=201)
def upload_asset(
    sid: str,
    file: UploadFile = File(...),
    title: str | None = Form(None),
    description: str | None = Form(None),
    kind: str | None = Form(None),
    duration_seconds: int | None = Form(None),
    thumbnail: UploadFile | None = File(None),
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    s = _solution(db, sid)
    filename = file.filename or "file"
    ext = os.path.splitext(filename.lower())[1]
    if ext in BLOCKED_EXTS:
        raise HTTPException(400, f"Files of type {ext} are not allowed")
    size = _file_size(file)
    max_mb = get_storage().config.max_upload_mb
    if size > max_mb * 1024 * 1024:
        raise HTTPException(413, f"File exceeds the {max_mb} MB limit")
    if size == 0:
        raise HTTPException(400, "File is empty")

    content_type = file.content_type
    if not content_type or content_type == "application/octet-stream":
        content_type = mimetypes.guess_type(filename)[0] or "application/octet-stream"
    if kind not in {"video", "presentation", "document", "image", "other"}:
        kind = detect_kind(filename, content_type)

    asset = Asset(
        id=str(uuid.uuid4()),
        solution_id=s.id,
        kind=kind,
        title=(title or os.path.splitext(filename)[0]).strip()[:300] or "Untitled",
        description=description,
        file_name=filename[:400],
        content_type=content_type,
        size_bytes=size,
        duration_seconds=duration_seconds,
        sort_order=max((a.sort_order for a in s.assets), default=-1) + 1,
    )
    if kind == "video" and not any(a.is_featured and a.kind == "video" for a in s.assets):
        asset.is_featured = True

    storage = get_storage()
    asset.blob_path = asset_blob_path(s.project.slug, s.slug, kind, asset.id, filename)

    # Thumbnail: explicit upload wins, then office-embedded preview, then the image itself
    thumb_bytes = None
    if thumbnail is not None and thumbnail.filename:
        thumb_bytes = make_thumbnail(thumbnail.file.read())
    if thumb_bytes is None and kind in {"presentation", "document"}:
        thumb_bytes = office_thumbnail(file.file, filename)
    if thumb_bytes is None and kind == "image" and not ext == ".svg":
        thumb_bytes = make_thumbnail(file.file)
        file.file.seek(0)

    storage.upload(asset.blob_path, file.file, content_type)
    if thumb_bytes:
        asset.thumbnail_path = thumbnail_blob_path(s.project.slug, s.slug, asset.id)
        storage.upload_bytes(asset.thumbnail_path, thumb_bytes, "image/jpeg")

    db.add(asset)
    log_activity(db, admin, "asset_uploaded", solution_id=s.id, asset_id=asset.id, detail=asset.title)
    db.commit()
    return asset_out(asset, admin=True)


# ---------------------------------------------------------------------------- direct browser uploads
class UploadSessionIn(BaseModel):
    file_name: str = Field(min_length=1, max_length=400)
    content_type: str | None = Field(default=None, max_length=200)
    size_bytes: int = Field(gt=0)
    kind: str | None = None


class UploadSessionOut(BaseModel):
    token: str
    asset_id: str
    mode: str  # azure-blocks | single-put
    upload_url: str
    block_size: int
    content_type: str
    kind: str
    blob_path: str


class UploadAbortIn(BaseModel):
    token: str


def _resolve_type(filename: str, content_type: str | None) -> str:
    if not content_type or content_type == "application/octet-stream":
        return mimetypes.guess_type(filename)[0] or "application/octet-stream"
    return content_type


@router.post("/solutions/{sid}/assets/upload-session", response_model=UploadSessionOut)
def create_upload_session(sid: str, body: UploadSessionIn, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    """Step 1 of a direct upload: validate the file and hand out a short-lived write URL for Blob Storage."""
    s = _solution(db, sid)
    ext = os.path.splitext(body.file_name.lower())[1]
    if ext in BLOCKED_EXTS:
        raise HTTPException(400, f"Files of type {ext} are not allowed")
    storage = get_storage()
    max_mb = storage.config.max_upload_mb
    if body.size_bytes > max_mb * 1024 * 1024:
        raise HTTPException(413, f"File exceeds the {max_mb} MB limit")
    content_type = _resolve_type(body.file_name, body.content_type)
    kind = body.kind if body.kind in {"video", "presentation", "document", "image", "other"} else detect_kind(body.file_name, content_type)
    asset_id = str(uuid.uuid4())
    path = asset_blob_path(s.project.slug, s.slug, kind, asset_id, body.file_name)
    token = create_upload_token(
        solution_id=s.id, asset_id=asset_id, path=path, file_name=body.file_name[:400], content_type=content_type, kind=kind, size=body.size_bytes
    )
    target = storage.upload_target(path, token)
    return UploadSessionOut(
        token=token, asset_id=asset_id, mode=target.mode, upload_url=target.url, block_size=target.block_size, content_type=content_type, kind=kind, blob_path=path
    )


def _server_thumbnail(asset_id: str) -> None:
    """Background job: build a thumbnail from the stored file (office previews, images without a client thumbnail)."""
    try:
        storage = get_storage()
        with SessionLocal() as db:
            a = db.get(Asset, asset_id)
            if not a or a.thumbnail_path or not a.blob_path:
                return
            with tempfile.SpooledTemporaryFile(max_size=32 * 1024 * 1024) as tmp:
                storage.download_to(a.blob_path, tmp)
                tmp.seek(0)
                thumb = office_thumbnail(tmp, a.file_name or "") if a.kind != "image" else make_thumbnail(tmp)
            if thumb:
                s = a.solution
                a.thumbnail_path = thumbnail_blob_path(s.project.slug, s.slug, a.id)
                storage.upload_bytes(a.thumbnail_path, thumb, "image/jpeg")
                db.commit()
    except Exception:
        log.exception("Server-side thumbnail generation failed for asset %s", asset_id)


@router.post("/solutions/{sid}/assets/complete", response_model=AssetOut, status_code=201)
def complete_upload(
    sid: str,
    background: BackgroundTasks,
    token: str = Form(...),
    title: str | None = Form(None),
    description: str | None = Form(None),
    duration_seconds: int | None = Form(None),
    thumbnail: UploadFile | None = File(None),
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Step 3 of a direct upload: verify the blob landed in storage and register the asset."""
    claims = read_upload_token(token)
    if not claims or claims["sid"] != sid:
        raise HTTPException(400, "Upload ticket is invalid or expired")
    s = _solution(db, sid)
    if db.get(Asset, claims["aid"]):
        raise HTTPException(409, "This upload was already completed")

    storage = get_storage()
    props = storage.properties(claims["path"])
    if props is None:
        raise HTTPException(400, "The file was not found in storage - the upload did not finish")
    max_mb = storage.config.max_upload_mb
    if props.size > max_mb * 1024 * 1024 or props.size > claims["size"] * 1.01 + 1024:
        storage.delete(claims["path"])
        raise HTTPException(413, "Uploaded file is larger than allowed")

    kind = claims["kind"]
    filename = claims["name"]
    asset = Asset(
        id=claims["aid"],
        solution_id=s.id,
        kind=kind,
        title=(title or os.path.splitext(filename)[0]).strip()[:300] or "Untitled",
        description=description,
        file_name=filename,
        content_type=props.content_type or claims["ct"],
        size_bytes=props.size,
        duration_seconds=duration_seconds,
        blob_path=claims["path"],
        sort_order=max((a.sort_order for a in s.assets), default=-1) + 1,
    )
    if kind == "video" and not any(a.is_featured and a.kind == "video" for a in s.assets):
        asset.is_featured = True

    if thumbnail is not None and thumbnail.filename:
        thumb = make_thumbnail(thumbnail.file.read())
        if thumb:
            asset.thumbnail_path = thumbnail_blob_path(s.project.slug, s.slug, asset.id)
            storage.upload_bytes(asset.thumbnail_path, thumb, "image/jpeg")

    db.add(asset)
    log_activity(db, admin, "asset_uploaded", solution_id=s.id, asset_id=asset.id, detail=asset.title)
    db.commit()

    ext = os.path.splitext(filename.lower())[1]
    if not asset.thumbnail_path:
        if ext in OFFICE_EXTS and props.size <= 300 * 1024 * 1024:
            background.add_task(_server_thumbnail, asset.id)
        elif kind == "image" and ext != ".svg" and props.size <= 40 * 1024 * 1024:
            background.add_task(_server_thumbnail, asset.id)
    return asset_out(asset, admin=True)


@router.post("/uploads/abort", status_code=204)
def abort_upload(body: UploadAbortIn, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    """Removes a partially or fully uploaded blob that was never registered as an asset."""
    claims = read_upload_token(body.token)
    if not claims:
        return
    if db.get(Asset, claims["aid"]) is None:
        get_storage().delete(claims["path"])


@router.post("/solutions/{sid}/assets/link", response_model=AssetOut, status_code=201)
def add_link_asset(sid: str, body: AssetLinkIn, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    s = _solution(db, sid)
    asset = Asset(
        solution_id=s.id,
        kind=body.kind,
        title=body.title,
        description=body.description,
        external_url=str(body.url),
        sort_order=max((a.sort_order for a in s.assets), default=-1) + 1,
    )
    if body.kind == "video" and not any(a.is_featured and a.kind == "video" for a in s.assets):
        asset.is_featured = True
    db.add(asset)
    log_activity(db, admin, "asset_linked", solution_id=s.id, detail=body.title)
    db.commit()
    return asset_out(asset, admin=True)


@router.patch("/assets/{aid}", response_model=AssetOut)
def update_asset(aid: str, body: AssetUpdate, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    a = _asset(db, aid)
    data = body.model_dump(exclude_unset=True)
    featured = data.pop("is_featured", None)
    for k, v in data.items():
        setattr(a, k, v)
    if featured is True:
        for other in a.solution.assets:
            other.is_featured = other.id == a.id
    elif featured is False:
        a.is_featured = False
    db.commit()
    return asset_out(a, admin=True)


@router.post("/assets/{aid}/thumbnail", response_model=AssetOut)
def upload_asset_thumbnail(aid: str, file: UploadFile = File(...), db: Session = Depends(get_db), _: User = Depends(require_admin)):
    a = _asset(db, aid)
    thumb = make_thumbnail(file.file.read())
    if not thumb:
        raise HTTPException(400, "Unsupported image file")
    s = a.solution
    a.thumbnail_path = thumbnail_blob_path(s.project.slug, s.slug, a.id)
    get_storage().upload_bytes(a.thumbnail_path, thumb, "image/jpeg")
    db.commit()
    return asset_out(a, admin=True)


@router.put("/solutions/{sid}/assets/order", response_model=list[AssetOut])
def reorder_assets(sid: str, body: AssetOrderIn, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    s = _solution(db, sid)
    index = {aid: i for i, aid in enumerate(body.asset_ids)}
    for a in s.assets:
        a.sort_order = index.get(a.id, len(index) + a.sort_order)
    db.commit()
    db.refresh(s)
    return [asset_out(a, admin=True) for a in sorted(s.assets, key=lambda x: x.sort_order)]


@router.delete("/assets/{aid}", status_code=204)
def delete_asset(aid: str, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    a = _asset(db, aid)
    s = a.solution
    paths = [p for p in (a.blob_path, a.thumbnail_path) if p]
    was_featured = a.is_featured and a.kind == "video"
    for g in s.grants:
        if g.asset_ids and a.id in g.asset_ids:
            g.asset_ids = [x for x in g.asset_ids if x != a.id]
    s.assets.remove(a)  # delete-orphan cascade removes the row
    if was_featured:
        nxt = next((x for x in s.assets if x.kind == "video"), None)
        if nxt:
            nxt.is_featured = True
    log_activity(db, admin, "asset_deleted", solution_id=s.id, detail=a.title)
    db.commit()
    storage = get_storage()
    for p in paths:
        storage.delete(p)


# ---------------------------------------------------------------------------- access / views
@router.get("/solutions/{sid}/grants", response_model=list[GrantOut])
def list_grants(sid: str, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    return [grant_out(g) for g in _solution(db, sid).grants]


@router.put("/solutions/{sid}/grants", response_model=list[GrantOut])
def replace_grants(sid: str, body: GrantsReplaceIn, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    s = _solution(db, sid)
    asset_ids = {a.id for a in s.assets}
    seen: set[tuple[str, str]] = set()
    new: list[SolutionGrant] = []
    for g in body.grants:
        if bool(g.user_id) == bool(g.role_id):
            raise HTTPException(400, "Each grant must target exactly one user or one role")
        key = ("u", g.user_id) if g.user_id else ("r", g.role_id)
        if key in seen:
            continue
        seen.add(key)
        if g.user_id and not db.get(User, g.user_id):
            raise HTTPException(400, "Unknown user in grants")
        if g.role_id and not db.get(Role, g.role_id):
            raise HTTPException(400, "Unknown role in grants")
        new.append(
            SolutionGrant(
                solution_id=s.id,
                user_id=g.user_id,
                role_id=g.role_id,
                show_description=g.show_description,
                show_try_url=g.show_try_url,
                allow_download=g.allow_download,
                asset_mode=g.asset_mode,
                asset_ids=[x for x in dict.fromkeys(g.asset_ids) if x in asset_ids],
            )
        )
    s.grants.clear()
    db.flush()
    s.grants.extend(new)
    log_activity(db, admin, "access_updated", solution_id=s.id, detail=f"{len(new)} audience(s)")
    db.commit()
    db.refresh(s)
    return [grant_out(g) for g in s.grants]


@router.post("/solutions/access", response_model=BulkAccessOut)
def add_access(body: BulkAccessIn, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    """Gives one audience access to several solutions: either all of them, or (on any error) none.

    It only ever adds access. Replacing an audience's existing access could reveal assets an admin has hidden from it.
    """
    if bool(body.user_id) == bool(body.role_id):
        raise HTTPException(400, "Choose exactly one user or one role")
    user = db.get(User, body.user_id) if body.user_id else None
    if body.user_id and not user:
        raise HTTPException(404, "User not found")
    if body.role_id and not db.get(Role, body.role_id):
        raise HTTPException(404, "Role not found")

    ids = list(dict.fromkeys(body.solution_ids))
    found = {s.id: s for s in db.execute(select(Solution).where(Solution.id.in_(ids))).scalars()}
    if len(found) != len(ids):
        raise HTTPException(404, "Some of these solutions no longer exist, so nothing was changed. Reload the page and try again.")

    out = BulkAccessOut(added=[], unchanged=[], via_role=[])
    for sid in ids:
        solution = found[sid]
        if any(g.user_id == body.user_id and g.role_id == body.role_id for g in solution.grants):
            out.unchanged.append(sid)
            continue
        out.added.append(sid)
        if user and effective_view(solution, user):
            out.via_role.append(sid)

    if body.dry_run or not out.added:
        return out

    for sid in out.added:
        db.add(
            SolutionGrant(
                solution_id=sid,
                user_id=body.user_id,
                role_id=body.role_id,
                show_description=body.show_description,
                show_try_url=body.show_try_url,
                allow_download=body.allow_download,
                asset_mode="all",
                asset_ids=[],
            )
        )
        log_activity(db, admin, "access_updated", solution_id=sid, detail="1 audience added")
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Access changed while this was being saved, so nothing was changed. Please try again.")
    return out


@router.get("/solutions/{sid}/preview", response_model=SolutionView)
def preview(sid: str, role_id: str | None = None, user_id: str | None = None, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    s = _solution(db, sid)
    if user_id:
        u = db.get(User, user_id)
        if not u:
            raise HTTPException(404, "User not found")
        view = effective_view(s, u, as_admin=u.is_admin)
    elif role_id:
        view = effective_view(s, role_id=role_id)
    else:
        view = EffectiveView.full()
    if view is None:
        raise HTTPException(404, "This audience has no access to the solution")
    return build_view(s, view)
