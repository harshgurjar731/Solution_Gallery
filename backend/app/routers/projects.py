from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import require_admin
from ..models import Project, User
from ..schemas import ProjectIn, ProjectOut
from ..services import log_activity, slugify, unique_slug
from ..storage import get_storage

router = APIRouter(prefix="/api/admin/projects", tags=["admin: projects"])


def _out(p: Project) -> ProjectOut:
    out = ProjectOut.model_validate(p)
    out.solution_count = len(p.solutions)
    out.published_count = sum(1 for s in p.solutions if s.status == "published")
    return out


@router.get("", response_model=list[ProjectOut])
def list_projects(db: Session = Depends(get_db), _: User = Depends(require_admin)):
    return [_out(p) for p in db.execute(select(Project).order_by(Project.name)).scalars()]


@router.post("", response_model=ProjectOut, status_code=201)
def create_project(body: ProjectIn, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    p = Project(**body.model_dump(), slug=unique_slug(db, Project, slugify(body.name)))
    db.add(p)
    log_activity(db, admin, "project_created", detail=p.name)
    db.commit()
    return _out(p)


@router.get("/{project_id}", response_model=ProjectOut)
def get_project(project_id: str, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    p = db.get(Project, project_id)
    if not p:
        raise HTTPException(404, "Project not found")
    return _out(p)


@router.patch("/{project_id}", response_model=ProjectOut)
def update_project(project_id: str, body: ProjectIn, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    p = db.get(Project, project_id)
    if not p:
        raise HTTPException(404, "Project not found")
    for k, v in body.model_dump().items():
        setattr(p, k, v)
    db.commit()
    return _out(p)


@router.delete("/{project_id}", status_code=204)
def delete_project(project_id: str, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    p = db.get(Project, project_id)
    if not p:
        raise HTTPException(404, "Project not found")
    slug = p.slug
    db.delete(p)
    log_activity(db, admin, "project_deleted", detail=p.name)
    db.commit()
    get_storage().delete_prefix(f"projects/{slug}")
