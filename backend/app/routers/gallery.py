from dataclasses import dataclass

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..models import Role, Solution, User
from ..schemas import EventIn, ProjectBrief, SolutionCard, SolutionView
from ..services import EffectiveView, accessible_solutions_query, build_view, effective_view, log_activity, project_brief, solution_card

router = APIRouter(prefix="/api/gallery", tags=["gallery"])


@dataclass(frozen=True)
class Audience:
    """Whose access decides what the gallery shows: normally the signed-in user's."""

    user: User | None = None
    role_id: str | None = None
    viewing_as: bool = False  # an admin is looking at the gallery as someone else

    @property
    def is_admin(self) -> bool:
        return self.user is not None and self.user.is_admin

    def view(self, solution: Solution) -> EffectiveView | None:
        return effective_view(solution, self.user, role_id=self.role_id, as_admin=self.is_admin)


def get_audience(
    view_as_role: str | None = None,
    view_as_user: str | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Audience:
    """Lets admins see the gallery as a role or a user.

    Anything wrong with the request, even an empty id, is an error. Falling back to the admin's own view would show
    everything while the admin believes they're seeing one audience's view.
    """
    if view_as_role is None and view_as_user is None:
        return Audience(user=user)
    if not user.is_admin:
        raise HTTPException(403, "Administrator access required")
    if view_as_role is not None and view_as_user is not None:
        raise HTTPException(400, "Choose one role or one user to view as")
    if view_as_role is not None:
        if not db.get(Role, view_as_role):
            raise HTTPException(404, "This role no longer exists")
        return Audience(role_id=view_as_role, viewing_as=True)
    target = db.get(User, view_as_user)
    if not target:
        raise HTTPException(404, "This user no longer exists")
    if not target.is_active:
        raise HTTPException(404, "This user is inactive, so they can't sign in")
    return Audience(user=target, viewing_as=True)


def _visible(db: Session, audience: Audience) -> list[tuple[Solution, EffectiveView]]:
    out = []
    query = accessible_solutions_query(audience.user, role_id=audience.role_id)
    for s in db.execute(query.order_by(Solution.updated_at.desc())).scalars():
        view = audience.view(s)
        if view:
            out.append((s, view))
    return out


@router.get("/solutions", response_model=list[SolutionCard])
def my_solutions(q: str | None = None, project: str | None = None, db: Session = Depends(get_db), audience: Audience = Depends(get_audience)):
    items = _visible(db, audience)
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
def my_projects(db: Session = Depends(get_db), audience: Audience = Depends(get_audience)):
    seen = {}
    for s, _ in _visible(db, audience):
        seen.setdefault(s.project_id, project_brief(s.project))
    return sorted(seen.values(), key=lambda p: p.name.lower())


@router.get("/solutions/{sid}", response_model=SolutionView)
def solution_detail(
    sid: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
    audience: Audience = Depends(get_audience),
):
    s = db.get(Solution, sid)
    if not s or (s.status != "published" and not audience.is_admin):
        raise HTTPException(404, "Solution not found")
    view = audience.view(s)
    if view is None:
        raise HTTPException(404, "Solution not found")
    if not audience.viewing_as:  # an admin checking someone's access isn't a real view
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
