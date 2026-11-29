from datetime import timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import require_admin
from ..models import ActivityLog, Asset, Project, Role, Solution, User, utcnow

router = APIRouter(prefix="/api/admin/stats", tags=["admin: stats"])

ACTION_LABELS = {
    "login": "signed in",
    "view": "viewed",
    "try_out": "launched the live demo of",
    "asset_open": "opened an asset in",
    "download": "downloaded an asset from",
    "solution_created": "created solution",
    "solution_updated": "updated solution",
    "solution_deleted": "deleted solution",
    "asset_uploaded": "uploaded an asset to",
    "asset_linked": "linked an asset to",
    "asset_deleted": "removed an asset from",
    "access_updated": "updated access for",
    "project_created": "created project",
    "project_deleted": "deleted project",
    "user_created": "onboarded user",
    "password_reset": "reset password for",
    "storage_updated": "updated the storage connection",
}


@router.get("")
def stats(db: Session = Depends(get_db), _: User = Depends(require_admin)):
    count = lambda model, *where: db.scalar(select(func.count()).select_from(model).where(*where)) or 0  # noqa: E731
    since = utcnow() - timedelta(days=30)

    top_rows = db.execute(
        select(Solution.id, Solution.name, func.count(ActivityLog.id).label("n"))
        .join(ActivityLog, ActivityLog.solution_id == Solution.id)
        .where(ActivityLog.action == "view", ActivityLog.created_at >= since)
        .group_by(Solution.id, Solution.name)
        .order_by(func.count(ActivityLog.id).desc())
        .limit(5)
    ).all()

    recent = db.execute(select(ActivityLog).order_by(ActivityLog.created_at.desc()).limit(15)).scalars().all()
    sol_names = dict(
        db.execute(select(Solution.id, Solution.name).where(Solution.id.in_({r.solution_id for r in recent if r.solution_id}))).all()
    )

    storage_bytes = db.scalar(select(func.coalesce(func.sum(Asset.size_bytes), 0))) or 0
    kinds = dict(db.execute(select(Asset.kind, func.count()).group_by(Asset.kind)).all())

    return {
        "users": count(User),
        "active_users": count(User, User.is_active.is_(True)),
        "roles": count(Role),
        "projects": count(Project),
        "solutions": count(Solution),
        "published": count(Solution, Solution.status == "published"),
        "assets": count(Asset),
        "storage_bytes": int(storage_bytes),
        "asset_kinds": kinds,
        "views_30d": count(ActivityLog, ActivityLog.action == "view", ActivityLog.created_at >= since),
        "tryouts_30d": count(ActivityLog, ActivityLog.action == "try_out", ActivityLog.created_at >= since),
        "top_solutions": [{"id": r.id, "name": r.name, "views": r.n} for r in top_rows],
        "recent_activity": [
            {
                "id": r.id,
                "user": r.user.full_name if r.user else "Deleted user",
                "action": ACTION_LABELS.get(r.action, r.action),
                "target": sol_names.get(r.solution_id) or r.detail,
                "created_at": r.created_at,
            }
            for r in recent
        ],
    }
