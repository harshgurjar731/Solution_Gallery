from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..models import Solution, User
from ..schemas import EventIn, ProjectBrief, SolutionCard, SolutionView
from ..services import accessible_solutions_query, build_view, effective_view, log_activity, project_brief, solution_card

router = APIRouter(prefix="/api/gallery", tags=["gallery"])


def _visible(db: Session, user: User) -> list[tuple[Solution, object]]:
    out = []
    for s in db.execute(accessible_solutions_query(user).order_by(Solution.updated_at.desc())).scalars():
        view = effective_view(s, user, as_admin=user.is_admin)
        if view:
            out.append((s, view))
    return out


@router.get("/solutions", response_model=list[SolutionCard])
def my_solutions(q: str | None = None, project: str | None = None, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    items = _visible(db, user)
    if project:
        items = [(s, v) for s, v in items if s.project.slug == project or s.project_id == project]
    if q:
        needle = q.lower().strip()
        items = [
            (s, v)
            for s, v in items
            if needle in s.name.lower()
            or needle in (s.tagline or "").lower()
            or needle in (s.industry or "").lower()
            or any(needle in t for t in (s.tags or []))
        ]
    return [solution_card(s, v) for s, v in items]


@router.get("/projects", response_model=list[ProjectBrief])
def my_projects(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    seen = {}
    for s, _ in _visible(db, user):
        seen.setdefault(s.project_id, project_brief(s.project))
    return sorted(seen.values(), key=lambda p: p.name.lower())


@router.get("/solutions/{sid}", response_model=SolutionView)
def solution_detail(sid: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    s = db.get(Solution, sid)
    if not s or (s.status != "published" and not user.is_admin):
        raise HTTPException(404, "Solution not found")
    view = effective_view(s, user, as_admin=user.is_admin)
    if view is None:
        raise HTTPException(404, "Solution not found")
    log_activity(db, user, "view", solution_id=s.id)
    db.commit()
    return build_view(s, view)


@router.post("/solutions/{sid}/events", status_code=204)
def track(sid: str, body: EventIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    s = db.get(Solution, sid)
    if not s or effective_view(s, user, as_admin=user.is_admin) is None:
        raise HTTPException(404, "Solution not found")
    if body.action != "view":
        log_activity(db, user, body.action, solution_id=s.id, asset_id=body.asset_id)
        db.commit()
